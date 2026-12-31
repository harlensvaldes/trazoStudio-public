"""Source-launcher tests: no external installs or user environment modifications."""
import json
import os
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from studio import launcher


class LauncherTests(unittest.TestCase):
    def test_requirements_check_uses_all_locked_distributions_and_pip_check(self):
        with patch.object(launcher.subprocess, "run") as run:
            run.return_value.returncode = 0
            self.assertTrue(launcher.dependencies_ready(Path("python")))
        command = run.call_args_list[0].args[0]
        self.assertIn("uvicorn==0.54.0", command)
        self.assertIn("scikit-image==0.26.0", command)
        self.assertIn("python-multipart==0.0.34", command)
        self.assertIn("starlette==1.10.0", command)
        self.assertEqual(run.call_args_list[1].args[0][-3:], ["-m", "pip", "check"])

    def test_invalid_lock_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            lock = Path(directory) / "unhashed.lock"
            lock.write_text("numpy==2.5.5\n")
            with patch.object(launcher, "LOCK", lock):
                with self.assertRaisesRegex(launcher.SetupError, "unhashed"):
                    launcher._locked_versions()

    def test_explicit_occupied_port_does_not_install_or_start(self):
        with patch.object(launcher, "port_available", return_value=False), \
             patch.object(launcher, "find_node") as check, \
             patch.object(launcher.subprocess, "Popen") as start, \
             patch.object(launcher.webbrowser, "open") as browser:
            self.assertEqual(launcher.main(["--port", "8765"]), 1)
        check.assert_not_called(); start.assert_not_called(); browser.assert_not_called()

    def test_default_busy_port_selects_loopback_alternative(self):
        with patch.object(launcher, "port_available", return_value=False), \
             patch.object(launcher.socket, "socket") as socket:
            probe = socket.return_value.__enter__.return_value
            probe.getsockname.return_value = ("127.0.0.1", 54321)
            self.assertEqual(launcher.select_port(None), 54321)
            probe.bind.assert_called_once_with(("127.0.0.1", 0))

    def test_invalid_existing_environment_is_not_overwritten(self):
        with tempfile.TemporaryDirectory() as directory:
            environment = Path(directory) / ".venv"
            environment.mkdir()
            with patch.object(launcher, "ENVIRONMENT", environment), \
                 patch.object(launcher.venv, "create") as create:
                with self.assertRaisesRegex(launcher.SetupError, "incomplete"):
                    launcher.prepare_python(install=True, offline=True)
        create.assert_not_called()

    def test_first_run_uses_hashes_binary_only_offline_and_rechecks(self):
        with tempfile.TemporaryDirectory() as directory:
            environment = Path(directory) / ".venv"
            python = launcher.python_in(environment)
            with patch.object(launcher, "ENVIRONMENT", environment), \
                 patch.object(launcher, "environment_supported", return_value=True), \
                 patch.object(launcher, "dependencies_ready", side_effect=[False, True]) as verify, \
                 patch.object(launcher, "_assert_python_install_paths") as paths, \
                 patch.object(launcher.venv, "create") as create, \
                 patch.object(launcher.subprocess, "run") as install:
                self.assertEqual(launcher.prepare_python(install=True, offline=True), python)
        create.assert_called_once_with(environment, with_pip=True)
        command = install.call_args.args[0]
        self.assertIn("--require-hashes", command)
        self.assertIn("--only-binary=:all:", command)
        self.assertIn("--no-index", command)
        self.assertIn("--no-user", command)
        self.assertEqual(command[command.index("--prefix") + 1], str(environment))
        self.assertEqual(install.call_args.kwargs["env"]["PIP_CONFIG_FILE"], os.devnull)
        paths.assert_called_once_with(python)
        self.assertEqual(command[-2:], ["-r", str(launcher.LOCK)])
        self.assertEqual(verify.call_count, 2)

    def test_pip_environment_drops_destination_and_config_overrides(self):
        env = {"PIP_TARGET": "outside-target", "PIP_PREFIX": "outside-prefix",
               "PIP_ROOT": "outside-root", "PIP_USER": "true", "PIP_CONFIG_FILE": "outside.ini",
               "PIP_NO_DEPS": "true", "PIP_REQUIRE_HASHES": "false",
               "PIP_CACHE_DIR": "shared-cache", "PIP_FIND_LINKS": "C:/local/wheels",
               "PIP_INDEX_URL": "https://mirror.invalid/simple", "HTTPS_PROXY": "https://proxy.invalid"}
        with patch.dict(launcher.os.environ, env, clear=True):
            actual = launcher._pip_env(offline=True)
        for key in ("PIP_TARGET", "PIP_PREFIX", "PIP_ROOT", "PIP_USER", "PIP_NO_DEPS", "PIP_REQUIRE_HASHES"):
            self.assertNotIn(key, actual)
        self.assertEqual(actual["PIP_CONFIG_FILE"], os.devnull)
        self.assertEqual(actual["PIP_CACHE_DIR"], "shared-cache")
        self.assertEqual(actual["PIP_FIND_LINKS"], "C:/local/wheels")
        self.assertEqual(actual["PIP_INDEX_URL"], "https://mirror.invalid/simple")
        self.assertEqual(actual["HTTPS_PROXY"], "https://proxy.invalid")

    def test_offline_find_links_rejects_remote_urls_and_unc(self):
        for link in ("https://example.invalid/wheels", "file://server/wheels", r"\\server\wheels"):
            with self.subTest(link=link), patch.dict(launcher.os.environ, {"PIP_FIND_LINKS":link}, clear=True):
                with self.assertRaisesRegex(launcher.SetupError, "Offline"):
                    launcher._pip_env(offline=True)
                self.assertEqual(launcher._pip_env(offline=False)["PIP_FIND_LINKS"],link)

    def test_actual_python_install_paths_must_resolve_inside_venv(self):
        with tempfile.TemporaryDirectory() as directory:
            base=Path(directory); env=base/'.venv'; env.mkdir()
            paths={"purelib":str(base/'outside'),"platlib":str(env/'site-packages'),
                   "scripts":str(env/'Scripts'),"data":str(env)}
            with patch.object(launcher, "ENVIRONMENT", env), patch.object(launcher.subprocess,"run") as probe:
                probe.return_value.stdout=json.dumps(paths)
                with self.assertRaisesRegex(launcher.SetupError,"outside"):
                    launcher._assert_python_install_paths(Path("python"))
                paths["purelib"]=str(env/'site-packages')
                probe.return_value.stdout=json.dumps(paths)
                launcher._assert_python_install_paths(Path("python"))

    def test_repair_does_not_run_pip_if_install_path_redirected(self):
        with tempfile.TemporaryDirectory() as directory:
            env=Path(directory)/".venv"; python=launcher.python_in(env)
            python.parent.mkdir(parents=True); python.touch()
            with patch.object(launcher,"ENVIRONMENT",env), \
                 patch.object(launcher,"environment_supported",return_value=True), \
                 patch.object(launcher,"dependencies_ready",return_value=False), \
                 patch.object(launcher,"_assert_python_install_paths",side_effect=launcher.SetupError("outside")), \
                 patch.object(launcher.subprocess,"run") as install:
                with self.assertRaisesRegex(launcher.SetupError,"outside"):
                    launcher.prepare_python(install=True,offline=True)
                install.assert_not_called()
    def test_existing_ready_python_never_reinstalls(self):
        with tempfile.TemporaryDirectory() as directory:
            environment = Path(directory) / ".venv"
            python = launcher.python_in(environment)
            python.parent.mkdir(parents=True)
            python.touch()
            with patch.object(launcher, "ENVIRONMENT", environment), \
                 patch.object(launcher, "environment_supported", return_value=True), \
                 patch.object(launcher, "dependencies_ready", return_value=True), \
                 patch.object(launcher.venv, "create") as create, \
                 patch.object(launcher.subprocess, "run") as install:
                self.assertEqual(launcher.prepare_python(install=True, offline=True), python)
        create.assert_not_called(); install.assert_not_called()

    def test_missing_node_does_not_create_python_or_launch(self):
        with patch.object(launcher.shutil, "which", return_value=None), \
             patch.object(launcher, "prepare_python") as python, \
             patch.object(launcher.subprocess, "Popen") as start:
            self.assertEqual(launcher.main(["--no-browser"]), 1)
        python.assert_not_called(); start.assert_not_called()

    def test_wrong_python_platform_does_not_prepare_anything(self):
        with patch.object(launcher, "_platform_supported", return_value=False), \
             patch.object(launcher, "find_node") as check, \
             patch.object(launcher.subprocess, "Popen") as start:
            self.assertEqual(launcher.main([]), 1)
        check.assert_not_called(); start.assert_not_called()

    def test_wrong_node_architecture_is_rejected(self):
        with patch.object(launcher.shutil, "which", return_value="node"), \
             patch.object(launcher.subprocess, "run") as run:
            run.return_value.stdout = '{"version":"22.17.0","arch":"ia32"}'
            with self.assertRaisesRegex(launcher.SetupError, "64-bit"):
                launcher.find_node()
            run.return_value.stdout = '{"version":"16.0.0","arch":"x64"}'
            with self.assertRaisesRegex(launcher.SetupError, "64-bit"):
                launcher.find_node()

    def test_windows_bundled_npm_avoids_a_broken_path_shim(self):
        with tempfile.TemporaryDirectory() as directory:
            node = Path(directory) / "node.exe"
            bundled = node.parent / "node_modules/npm/bin/npm-cli.js"
            bundled.parent.mkdir(parents=True)
            bundled.touch()
            with patch.object(launcher.shutil, "which", return_value="broken-npm.cmd"), \
                 patch.object(launcher.subprocess, "run") as run:
                run.return_value.returncode = 0
                self.assertEqual(launcher.find_npm(node), [str(node), str(bundled)])
            self.assertEqual(run.call_args.args[0], [str(node), str(bundled), "--version"])

    def test_missing_offline_packages_propagates_failure_without_server(self):
        failed = subprocess.CalledProcessError(1, ["local-install"])
        for function in ("prepare_python", "prepare_node"):
            with self.subTest(stage=function), \
                 patch.object(launcher, "find_node", return_value=Path("node")), \
                 patch.object(launcher, "prepare_python", return_value=Path("python")), \
                 patch.object(launcher, "prepare_node"), \
                 patch.object(launcher, function, side_effect=failed), \
                 patch.object(launcher.subprocess, "Popen") as start:
                self.assertEqual(launcher.main(["--offline"]), 1)
                start.assert_not_called()

    def test_canvas_lock_and_actual_png_probe(self):
        with tempfile.TemporaryDirectory() as directory:
            headless = Path(directory)
            (headless / "package-lock.json").write_text(json.dumps({"packages": {
                "node_modules/@napi-rs/canvas": {"version": "1.2.1"}}}))
            package = headless / "node_modules/@napi-rs/canvas/package.json"
            package.parent.mkdir(parents=True)
            package.write_text('{"version":"1.0.0"}')
            with patch.object(launcher, "HEADLESS", headless), \
                 patch.object(launcher.subprocess, "run") as probe:
                self.assertFalse(launcher.canvas_ready(Path("node")))
                probe.assert_not_called()
                package.write_text('{"version":"1.2.1"}')
                probe.return_value.returncode = 1
                self.assertFalse(launcher.canvas_ready(Path("node")))
                probe.return_value.returncode = 0
                self.assertTrue(launcher.canvas_ready(Path("node")))
                self.assertIn("89504e470d0a1a0a", probe.call_args.args[0][-1])

    def test_node_install_local_lock_and_rechecks(self):
        with tempfile.TemporaryDirectory() as directory, \
             patch.object(launcher, "HEADLESS", Path(directory)) as headless, \
             patch.object(launcher, "canvas_ready", side_effect=[False, True]) as ready, \
             patch.object(launcher, "find_npm", return_value=["node","npm-cli.js"]), \
             patch.dict(launcher.os.environ, {"npm_config_global":"true","npm_config_prefix":"outside","npm_config_cache":"shared"}), \
             patch.object(launcher.subprocess, "run") as install:
            launcher.prepare_node(Path("node"), install=True, offline=True)
        command = install.call_args.args[0]
        self.assertEqual(command[:3], ["node","npm-cli.js","ci"])
        self.assertIn("--ignore-scripts", command)
        self.assertIn("--offline", command)
        self.assertNotIn("-g", command)
        self.assertIn("--global=false", command)
        self.assertEqual(command[command.index("--prefix")+1],str(headless))
        env=install.call_args.kwargs["env"]
        self.assertNotIn("NPM_CONFIG_GLOBAL",{k.upper() for k in env})
        self.assertNotIn("NPM_CONFIG_PREFIX",{k.upper() for k in env})
        self.assertIn("shared",env.values())
        self.assertEqual(install.call_args.kwargs["cwd"], headless)
        self.assertEqual(ready.call_count, 2)

    def test_invalid_canvas_after_install_blocks_start(self):
        with patch.object(launcher, "find_node", return_value=Path("node")), \
             patch.object(launcher, "prepare_python", return_value=Path("python")), \
             patch.object(launcher, "canvas_ready", return_value=False), \
             patch.object(launcher, "find_npm", return_value=["npm"]), \
             patch.object(launcher.subprocess, "run"), \
             patch.object(launcher.subprocess, "Popen") as start:
            self.assertEqual(launcher.main(["--no-browser"]), 1)
        start.assert_not_called()

    def test_optional_video_missing_vs_unverified_are_distinct(self):
        for present, message in (({'ffmpeg': False, 'ffprobe': False}, "tools missing"),
                                 ({'ffmpeg': True, 'ffprobe': True}, "could not be verified")):
            with self.subTest(present=present), \
                 patch.object(launcher.subprocess, "run") as run, \
                 patch("builtins.print") as print_:
                run.return_value.stdout = json.dumps({
                    "capabilities": {"available": False}, "present": present})
                self.assertFalse(launcher.report_video_capabilities(Path("python")))
                self.assertIn(message, print_.call_args.args[0])

    def test_redirected_environment_never_installs(self):
        with patch.object(launcher.Path, "resolve", return_value=Path("elsewhere")), \
             patch.object(launcher.venv, "create") as create, \
             patch.object(launcher.subprocess, "run") as install:
            with self.assertRaisesRegex(launcher.SetupError, "points elsewhere"):
                launcher.prepare_python(install=True, offline=True)
        create.assert_not_called(); install.assert_not_called()

    def test_redirected_invalid_node_modules_never_installs(self):
        with patch.object(launcher, "canvas_ready", return_value=False), \
             patch.object(launcher.Path, "resolve", return_value=Path("elsewhere")), \
             patch.object(launcher.subprocess, "run") as install:
            with self.assertRaisesRegex(launcher.SetupError, "points elsewhere"):
                launcher.prepare_node(Path("node"), install=True, offline=True)
        install.assert_not_called()

    def test_check_is_noninstalling_nonserving_and_ffmpeg_optional(self):
        with patch.object(launcher, "find_node", return_value=Path("node")), \
             patch.object(launcher, "prepare_python", return_value=Path("python")) as python, \
             patch.object(launcher, "prepare_node") as node, \
             patch.object(launcher, "report_video_capabilities", return_value=False), \
             patch.object(launcher.subprocess, "Popen") as start:
            self.assertEqual(launcher.main(["--check"]), 0)
        python.assert_called_once_with(install=False, offline=False)
        node.assert_called_once_with(Path("node"), install=False, offline=False)
        start.assert_not_called()

    def test_child_readiness_is_not_another_servers_response(self):
        process = MagicMock(); process.poll.return_value = None
        with patch.object(launcher.urllib.request, "urlopen") as request:
            self.assertFalse(launcher.wait_for_server(process, launcher.ADDRESS, threading.Event(), timeout=.01))
        request.assert_not_called()
        ready = threading.Event()
        process.stdout = iter(["INFO: Uvicorn running on http://127.0.0.1:87650 (Press CTRL+C to quit)\n"])
        launcher._relay_output(process, ready, launcher.ADDRESS)
        self.assertFalse(ready.is_set())
        process.stdout = iter(["INFO: Uvicorn running on http://127.0.0.1:8765 (Press CTRL+C to quit)\n"])
        launcher._relay_output(process, ready, launcher.ADDRESS)
        self.assertTrue(ready.is_set())

    def test_ready_child_browses_selected_url_even_without_ffmpeg(self):
        process = MagicMock(); process.wait.return_value = 0; process.poll.return_value = 0
        with patch.object(launcher, "find_node", return_value=Path("node")), \
             patch.object(launcher, "prepare_python", return_value=Path("python")), \
             patch.object(launcher, "prepare_node"), \
             patch.object(launcher, "report_video_capabilities", return_value=False), \
             patch.object(launcher, "select_port", return_value=18765), \
             patch.object(launcher.subprocess, "Popen", return_value=process) as start, \
             patch.object(launcher, "wait_for_server", return_value=True), \
             patch.object(launcher.webbrowser, "open", return_value=True) as browser:
            self.assertEqual(launcher.main([]), 0)
        self.assertIn("studio.app:app", start.call_args.args[0])
        self.assertIn("127.0.0.1", start.call_args.args[0])
        browser.assert_called_once_with("http://127.0.0.1:18765/")

    def test_failed_start_does_not_browse_and_stops_own_process(self):
        process = MagicMock(); process.poll.return_value = None
        with patch.object(launcher, "find_node", return_value=Path("node")), \
             patch.object(launcher, "prepare_python", return_value=Path("python")), \
             patch.object(launcher, "prepare_node"), \
             patch.object(launcher, "report_video_capabilities", return_value=True), \
             patch.object(launcher, "select_port", return_value=18765), \
             patch.object(launcher.subprocess, "Popen", return_value=process), \
             patch.object(launcher, "wait_for_server", return_value=False), \
             patch.object(launcher.webbrowser, "open") as browser:
            self.assertEqual(launcher.main([]), 1)
        browser.assert_not_called()
        process.terminate.assert_called_once()


if __name__ == "__main__":
    unittest.main()
