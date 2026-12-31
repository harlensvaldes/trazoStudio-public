"""Native Entrance inspector / timeline / local interactive preview smoke.

Run against an explicitly selected local Scene005 service. Uses an existing
Illustration newly generated from the public cactus example by public_smoke.py.
"""
from pathlib import Path
import hashlib
import json
import os
from playwright.sync_api import sync_playwright
from project_save_browser_fixture import SAVE_DOWNLOAD_DOUBLE

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / ".work" / "scene-qa" / "entrance-ui"
OUT.mkdir(parents=True, exist_ok=True)
BASE = os.environ["TRAZO_SCENE_TEST_URL"]
EDGE = os.environ.get("TRAZO_BROWSER_EXECUTABLE", r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
SOURCE = ROOT / ".work/public-cactus-generated.trazo"
MODES = ["slide-left", "slide-right", "slide-top", "slide-bottom", "fade", "scale", "instant", "draw"]


def save(page, name):
    with page.expect_download(timeout=60000) as event:
        page.locator("#scene-save").click()
    dest = OUT / name
    event.value.save_as(dest)
    return json.loads(dest.read_bytes())


def seek(page, frame):
    page.locator("#scene-timeline-seek").evaluate(
        "(el,frame)=>{el.value=frame;el.dispatchEvent(new Event('input',{bubbles:true}));"
        "el.dispatchEvent(new Event('change',{bubbles:true}));}", frame
    )
    canvas = page.locator("#scene-timeline-live-canvas")
    page.wait_for_function(
        "(f)=>document.querySelector('#scene-timeline-live-canvas').dataset.frameIndex===String(f)",
        arg=frame, timeout=60000,
    )
    return hashlib.sha256(canvas.evaluate("(c)=>c.toDataURL()").encode()).hexdigest()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=EDGE, headless=True, args=["--lang=en-US"])
    page = browser.new_page(viewport={"width": 1500, "height": 1000}, accept_downloads=True, locale="en-US")
    errors, requests, mode_receipts = [], [], {}
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("request", lambda r: requests.append(r.url))
    page.add_init_script(SAVE_DOWNLOAD_DOUBLE)
    page.goto(BASE + "/scene", wait_until="networkidle")
    page.locator("#scene-format-width").fill("640")
    page.locator("#scene-format-height").fill("360")
    page.locator("#scene-format-form button[type=submit]").click()
    page.locator("#scene-import-file").set_input_files(str(SOURCE))
    page.wait_for_function("document.querySelector('#scene-banner').dataset.kind==='success'", timeout=60000)
    select = page.locator("#scene-element-entrance")
    assert select.input_value() == "draw"
    original = save(page, "original.scene")
    assert "entrance" not in original["elements"][0] and "timeline" not in original
    select.select_option("fade")
    before_timeline = save(page, "fade-before-timeline.scene")
    assert before_timeline["elements"][0]["entrance"] == "fade"
    assert before_timeline["assets"] == original["assets"]
    page.locator("#scene-undo").click()
    assert select.input_value() == "draw"
    page.locator("#scene-redo").click()
    assert select.input_value() == "fade"
    page.locator("#scene-timeline-enable").click()
    page.locator("#scene-timeline-upgrade").click()
    assert page.locator("#scene-timeline-split").is_disabled()
    assert page.locator("#scene-timeline-split-zones").is_disabled()
    assert "Choose Draw strokes" in page.locator("#scene-timeline-split").get_attribute("title")
    clip = page.locator("#scene-timeline-clips button").first
    assert clip.get_attribute("data-entrance") == "fade"
    page.locator("#scene-context-element").click()
    baseline = save(page, "enabled.scene")
    c = baseline["timeline"]["clips"][0]
    start, middle, end = c["startFrame"], c["startFrame"] + c["durationFrames"]//2, c["startFrame"] + c["durationFrames"]-1
    for mode in MODES:
        select.select_option(mode)
        assert clip.get_attribute("data-entrance") == mode
        model = save(page, mode + ".scene")
        assert model["timeline"] == baseline["timeline"] and model["assets"] == baseline["assets"]
        assert model["elements"][0].get("entrance", "draw") == mode
        assert page.locator("#scene-timeline-split").is_disabled() == (mode != "draw")
        assert page.locator("#scene-timeline-split-zones").is_disabled() == (mode != "draw")
        page.locator("#scene-timeline-frame").click()
        hashes = [seek(page, f) for f in [start, middle, end]]
        if mode == "instant":
            assert hashes[0] == hashes[1] == hashes[2], hashes
        else:
            assert len(set(hashes)) > 1, (mode, hashes)
        mode_receipts[mode] = {"canvasHashes": hashes, "clipLabel": clip.inner_text()}
        if mode == "slide-left":
            seek(page, middle)
            select.scroll_into_view_if_needed()
            page.screenshot(path=str(OUT / "slide-left-mid.png"))
        page.locator("#scene-timeline-edit").click()
    # Persist a non-draw target and reopen; the default is not silently rewritten.
    select.select_option("slide-left")
    saved = save(page, "reopen-slide-left.scene")
    page.locator("#scene-open-file").set_input_files(str(OUT / "reopen-slide-left.scene"))
    page.wait_for_function("document.querySelector('#scene-banner').dataset.kind==='success'", timeout=60000)
    page.locator("#scene-timeline-clips button").first.click()
    page.locator("#scene-context-element").click()
    assert select.input_value() == "slide-left"
    assert save(page, "reopened.scene") == saved
    # Return to Draw, then split. Non-draw choices must not silently merge/retime.
    select.select_option("draw")
    assert not page.locator("#scene-timeline-split").is_disabled()
    page.locator("#scene-timeline-split").click()
    page.locator("#scene-timeline-split-count").fill("7")
    page.locator("#scene-timeline-split-duration").fill("1.5")
    page.locator("#scene-timeline-split-apply").click()
    assert page.locator("#scene-timeline-clips button").count() == 2
    assert select.is_disabled()
    assert "Merge the drawing parts" in page.locator("#scene-entrance-note").inner_text()
    assert not page.locator("#scene-timeline-merge").is_disabled()
    page.locator("#scene-context-element").click()
    select.scroll_into_view_if_needed()
    page.screenshot(path=str(OUT / "multipart-block.png"))
    page.locator("#scene-undo").click()
    assert not select.is_disabled()
    assert select.input_value() == "draw"
    assert not any("/timeline/frame" in x or "/timeline/video" in x for x in requests)
    assert not errors, errors
    receipt = {"result":"PASS","modes":mode_receipts,"previewHttpFrames":0,"previewHttpVideos":0,
               "defaultDrawPropertyAbsent":True,"assetUnchanged":True,"timelineUnchanged":True,
               "saveReopen":True,"multiPartBlocked":True,"pageErrors":errors}
    (OUT / "receipt.json").write_text(json.dumps(receipt, indent=2), encoding="utf-8")
    print(json.dumps(receipt))
    browser.close()
