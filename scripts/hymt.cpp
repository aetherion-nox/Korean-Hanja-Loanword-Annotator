#include <cmath>
#include <algorithm>
#include <exception>
#include <cstdio>
#include "llama.h"
#include <emscripten.h>
#include <string>
#include <vector>

static llama_model *model;
static llama_context *ctx;

extern "C" EMSCRIPTEN_KEEPALIVE int load_model() try {
    llama_backend_init();
    auto m = llama_model_default_params();
    m.load_mode = LLAMA_LOAD_MODE_NONE;
    m.n_gpu_layers = 0;
    model = llama_model_load_from_file("/model.gguf", m);
    if (!model) return 0;
    auto p = llama_context_default_params();
    p.n_ctx = 1024;
    p.n_batch = 1024;
    p.n_threads = p.n_threads_batch = 1;
    ctx = llama_init_from_model(model, p);
    return ctx != nullptr;
} catch(const std::exception &e) {
    fprintf(stderr,"STQ model init: %s\n",e.what());
    return 0;
}
extern "C" EMSCRIPTEN_KEEPALIVE int choose_digit(const char *message, int count) try {
    auto vocab = llama_model_get_vocab(model);
    static std::vector<llama_token> previous;
    // Exact user-only template from tencent/Hy-MT2-1.8B/chat_template.jinja.
    const std::string input = std::string("<｜hy_begin▁of▁sentence｜><｜hy_User｜>") +
        message + "<｜hy_Assistant｜>";
    if (count < 1 || count > 9) return -1;
    llama_token tokens[1024];
    int n = llama_tokenize(vocab, input.data(), input.size(), tokens, 1024, false, true);
    if (n <= 0) return -2;
    // Reuse an exact token prefix and always recompute the final logits.
    auto memory=llama_get_memory(ctx);
    int shared=0;
    while (shared<n-1 && shared<int(previous.size()) && tokens[shared]==previous[shared]) ++shared;
    if (!shared || !llama_memory_seq_rm(memory,0,shared,-1)) {
        llama_memory_clear(memory,true);
        shared=0;
    }
    previous.clear();
    if (llama_decode(ctx, llama_batch_get_one(tokens+shared,n-shared))) return -3;
    previous.assign(tokens,tokens+n);
    const float *scores = llama_get_logits_ith(ctx, -1);
    if (!scores) return -4;
    // The highest permitted first-token logit is the entire answer.
    // Do not sample free text or decode a second token.
    int winner = 0;
    float best = 0;
    for (int i=0; i<=count; ++i) {
        const char digit = '0'+i;
        llama_token token;
        if (llama_tokenize(vocab,&digit,1,&token,1,false,false)!=1) return -5;
        const float score=scores[token];
        if (!std::isfinite(score)) return -6;
        if (!i || score>best) { best=score; winner=i; }
        else if (score==best) winner=0;
    }
    return winner;
} catch(const std::exception &e) {
    fprintf(stderr,"STQ candidate scoring: %s\n",e.what());
    return -7;
}
