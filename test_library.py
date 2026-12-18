import os
import unittest
from unittest.mock import patch
from pathlib import Path
import library as lib


@patch.dict(os.environ, {"BOT_TOKEN":"123:test", "DISPATCH_TOKEN":"fake", "GITHUB_REPOSITORY":"demo/tendies-library",
                         "CF_ACCOUNT_ID":"abc", "CF_API_TOKEN":"secret", "ADMIN_ID":"777", "GH_TOKEN":"test",
                         "JOB":"a"*24})
class TestLibrary(unittest.TestCase):
    def setUp(self):
        if os.getenv("TEST_PACKAGE"):
            self.package = Path(os.environ["TEST_PACKAGE"]).read_bytes()
        else:
            stream = lib.io.BytesIO()
            with lib.zipfile.ZipFile(stream, "w") as archive:
                archive.writestr("descriptors/id/a.wallpaper/Wallpaper.plist", lib.plistlib.dumps({}))
                archive.writestr("descriptors/id/a.wallpaper/a.ca/main.caml","<caml/>")
            self.package = stream.getvalue()

    def test_bad_package(self):
        with self.assertRaises(lib.zipfile.BadZipFile):
            lib.check_package(b"garbage")
        stream = lib.io.BytesIO()
        with lib.zipfile.ZipFile(stream, "w") as archive:
            archive.writestr("descriptors/../../bad",b"data")
        with self.assertRaises(ValueError):
            lib.check_package(stream.getvalue())

    @patch.object(lib, "request")
    def test_deploy(self, req):
        req.side_effect = [
            {"ok":True,"result":{"username":"demo_bot"}},
            {"private":False,"default_branch":"main"},
            {"success":True,"result":{"subdomain":"demo"}},
            {"success":True,"result":[]},
            {"success":True,"result":{"uuid":"example"}},
            {"success":True,"result":{}},
            {"success":True,"result":{}},
            b"OK", {"bot":"demo_bot","items":[]},
            {"ok":True,"result":True}
        ]
        lib.deploy()
        body=req.call_args_list[5].args[2]
        self.assertIn(b'"type": "secret_text"',body)
        self.assertIn(b'"type": "d1"',body)
        self.assertEqual(req.call_args.args[2]["url"], "https://tendies-library.demo.workers.dev/telegram")
        self.assertEqual(req.call_args.args[2]["secret_token"],lib.secret("telegram"))

    @patch.object(lib,"request")
    def test_publish(self, req):
        req.side_effect = [
            {"ok":True,"result":{"url":"https://tendies-library.demo.workers.dev/telegram"}},
            b'{"state":"queued","doc":"doc","video":"vid"}',
            lib.urllib.error.HTTPError("url",404,"missing",{},None),
            {"ok":True,"result":{"file_path":"file1"}}, self.package,
            {"ok":True,"result":{"file_path":"file2"}}, b"0000ftypisom",
            {"id":555}, {}, {}, {}, b"OK"
        ]
        lib.publish()
        calls=req.call_args_list
        self.assertEqual(calls[8].args[2],self.package)
        self.assertEqual(calls[10].args[2]["draft"],False)
        self.assertEqual(calls[-1].args[2]["action"],"done")

    @patch.object(lib,"gh")
    def test_cleanup(self, gh):
        gh.side_effect=[{"id":123},None,None]
        lib.release("art-test",{"state":"removing"})
        self.assertEqual(gh.call_args_list[1].args,("releases/123","DELETE"))
        self.assertEqual(gh.call_args.args,("git/refs/tags/art-test","DELETE"))
