#include <algorithm>
#include <exception>
#include <cstdio>
#include "llama.h"
#include <emscripten.h>
#include <string>
#include <vector>

static llama_model *model;
static llama_context *ctx;
static std::string output;
extern "C" EMSCRIPTEN_KEEPALIVE int load_model() try {
    llama_backend_init();
    auto m = llama_model_default_params();
    m.load_mode = LLAMA_LOAD_MODE_NONE;
    m.n_gpu_layers = 0;
    model = llama_model_load_from_file("/model.gguf", m);
    if (!model) return 0;
    auto p = llama_context_default_params();
    p.n_ctx = 1024;
    p.n_batch = 512;
    p.n_threads = p.n_threads_batch = 1;
    ctx = llama_init_from_model(model, p);
    return ctx != nullptr;
} catch(const std::exception &e) {
    fprintf(stderr,"STQ model init: %s\n",e.what());
    return 0;
}
extern "C" EMSCRIPTEN_KEEPALIVE const char *translate(const char *message) try {
    auto vocab = llama_model_get_vocab(model);
    llama_memory_clear(llama_get_memory(ctx), true);
    // Exact user-only template from tencent/Hy-MT2-1.8B/chat_template.jinja.
    const std::string input = std::string("<｜hy_begin▁of▁sentence｜><｜hy_User｜>") +
        message + "<｜hy_Assistant｜>";
    const std::string stop = "<｜hy_place▁holder▁no▁2｜>";
    llama_token eos;
    bool have_stop = llama_tokenize(vocab,stop.data(),stop.size(),&eos,1,false,true)==1;
    llama_token tokens[512];
    int n = llama_tokenize(vocab, input.data(), input.size(), tokens, 512, false, true);
    EM_ASM({self.postMessage({progress:"prefill "+$0});},n);
    if (n <= 0 || llama_decode(ctx, llama_batch_get_one(tokens,n))) return nullptr;
    output.clear();
    for (int i=0; i<std::min(144,2*n+8); ++i) {
        EM_ASM({self.postMessage({progress:"decode "+$0});},i);
        auto scores = llama_get_logits_ith(ctx, -1);
        if (!scores) return nullptr;
        llama_token next = 0;
        int count = llama_vocab_n_tokens(vocab);
        for (int j=1; j<count; ++j) if (scores[j]>scores[next]) next=j;
        if ((have_stop && next==eos) || llama_vocab_is_eog(vocab,next)) return output.c_str();
        char piece[1024];
        int size = llama_token_to_piece(vocab,next,piece,sizeof(piece),0,false);
        if (size<0) return nullptr;
        output.append(piece,size);
        if (llama_decode(ctx,llama_batch_get_one(&next,1))) return nullptr;
    }
    return nullptr;
} catch(const std::exception &e) {
    fprintf(stderr,"STQ decode: %s\n",e.what());
    return nullptr;
}
