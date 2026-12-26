from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

class ReleaseBaselineTest(unittest.TestCase):
    def test_ci_and_release_use_only_official_product_baselines(self):
        for name in ("product.yml", "release.yml"):
            raw = (ROOT / ".github" / "workflows" / name).read_text()
            self.assertNotIn("build-runtime-v1", raw)
            self.assertIn("scripts/release_inputs.py", raw)

    def test_download_uses_exact_version_and_name_and_checks_digest(self):
        import release_inputs as ri
        with TemporaryDirectory() as tmp, patch.dict(ri.os.environ, {"GITHUB_REPOSITORY":"owner/project"}):
            dest = Path(tmp) / "download.zip"
            def fake_download(argv, **_kwargs):
                self.assertEqual(argv, ["gh", "release", "download", "web-v2.0.14-stable", "--repo", "owner/project",
                                        "--pattern", "hanja_dict.zip", "--output", str(dest)])
                dest.write_bytes(b"wrong content")
                return subprocess.CompletedProcess(argv, 0)
            with patch.object(ri.subprocess, "run", side_effect=fake_download):
                with self.assertRaisesRegex(ValueError, "SHA-256"):
                    ri.download("hanja", dest)
            self.assertFalse(dest.exists())

if __name__ == "__main__":
    unittest.main()
