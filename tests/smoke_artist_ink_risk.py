"""Actual Edge import and artist advisory, isolated local Studio."""
from pathlib import Path
from hashlib import sha256
import json, os
from playwright.sync_api import sync_playwright
from tests.test_ink_risk import fixture

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'.work'/'artist013-ink-risk';OUT.mkdir(parents=True,exist_ok=True)
BASE=os.environ['TRAZO_INK_RISK_URL'];assert BASE.startswith('http://127.0.0.1:')
EDGE=os.environ.get('TRAZO_BROWSER_EXECUTABLE',r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')
files={name:OUT/(name+'.png') for name in ('black-fill','gray-fill','clean-lines','magenta-lines-black-fill','magenta-fill')}
for name,kind,ink in [('black-fill','black','black'),('gray-fill','#646464','black'),('clean-lines','line','black'),('magenta-lines-black-fill','black','magenta'),('magenta-fill','magenta','magenta')]:files[name].write_bytes(fixture(kind,ink))
original={n:sha256(p.read_bytes()).hexdigest() for n,p in files.items()}
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,executable_path=EDGE,args=['--lang=en-US'])
    page=browser.new_page(viewport={'width':1366,'height':768},locale='en-US',accept_downloads=True);page.set_default_timeout(25000)
    errors=[];requests=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('request',lambda r:requests.append(r.url));page.on('dialog',lambda dialog:dialog.accept())
    page.goto(BASE+'/',wait_until='networkidle')
    def opened(name):
        page.locator('#file-input').set_input_files(str(files[name]));page.wait_for_function("n=>document.querySelector('#source-name').textContent===n",arg=name+'.png')
    def review():
        page.wait_for_function("document.querySelector('#ink-risk-title').textContent.includes('broad ink')&&!document.querySelector('#ink-risk-card').hidden")
        assert page.locator('#generate').is_enabled()
    def await_clear():
        # Request has completed, not merely a hidden card during replacement.
        page.wait_for_function("typeof inkRiskReport!=='undefined'&&inkRiskReport?.status==='clear' && document.querySelector('#ink-risk-card').hidden")
    def risk():return page.evaluate('inkRiskReport')
    opened('black-fill');review();first=risk();assert first['region_count']==1 and first['ink_mode']!='magenta'
    page.screenshot(path=str(OUT/'01-warning.png'));page.locator('#ink-risk-review').click();assert page.locator('#ink-risk-overlay').is_visible() and page.locator('#ink-risk-overlay rect').count()==1
    box=page.locator('#ink-risk-overlay').bounding_box();art=page.locator('#artboard').bounding_box();assert all(abs(box[k]-art[k])<2 for k in ('x','y','width','height'))
    page.screenshot(path=str(OUT/'02-highlight.png'));page.locator('#ink-risk-review').click();assert not page.locator('#ink-risk-overlay').is_visible()
    opened('gray-fill');assert page.locator('#ts-tab-prepare-ink').is_visible();page.locator('#auto-threshold').uncheck();page.locator('#threshold').fill('70');await_clear();assert risk()['threshold_used']==70
    page.screenshot(path=str(OUT/'03-threshold-clear.png'));page.locator('#threshold').fill('150');review();assert risk()['threshold_used']==150
    page.locator('#ink-risk-review').click();assert page.locator('#ink-risk-overlay rect').count()==1;page.screenshot(path=str(OUT/'04-threshold-review.png'))
    opened('magenta-lines-black-fill');assert page.locator('#ts-tab-prepare-ink').is_visible();page.locator('#ink-mode').select_option('magenta');await_clear();assert risk()['threshold_used'] is None
    page.screenshot(path=str(OUT/'05-magenta-clear.png'));opened('magenta-fill');review();assert risk()['ink_mode']=='magenta' and risk()['threshold_used'] is None
    page.locator('#ink-risk-review').click();page.screenshot(path=str(OUT/'06-magenta-review.png'))
    # Native generation remains available; warning and boxes are editor-only.
    page.locator('#generate').click();page.wait_for_function("!document.querySelector('#generate').disabled&& !document.querySelector('#view-tab-result').disabled",timeout=90000)
    assert not page.locator('#ink-risk-overlay').is_visible();page.screenshot(path=str(OUT/'07-continue-native.png'))
    # Real late request deliberately paused by Playwright, then replaced. Browser
    # abort or late arrival must not cross source identities; no fake payload.
    held=[]
    def hold_first(route):
        if not held:held.append(route)
        else:route.continue_()
    page.route('**/api/mask-preview',hold_first);opened('magenta-fill');page.wait_for_function("document.querySelector('#ink-risk-title').textContent.includes('Checking')");page.wait_for_timeout(600);assert held
    opened('clean-lines');page.unroute('**/api/mask-preview',hold_first)
    try:held[0].continue_()
    except Exception:pass # actual cancelled request no longer available
    await_clear();assert not page.locator('#ink-risk-overlay').is_visible()
    page.screenshot(path=str(OUT/'08-source-replaced.png'))
    assert all(sha256(p.read_bytes()).hexdigest()==original[n] for n,p in files.items())
    assert not errors,errors
    receipt={'status':'PASS','first':first,'source_original_sha256':original,'threshold_clear':70,'threshold_review':150,'magenta_dark_fill_clear':True,'magenta_selected_fill_review':True,'unchanged_source_bytes':True,'continued_native_generation':True,'stale_source_rejected':True,'mask_requests':sum('/api/mask-preview' in s for s in requests),'page_errors':errors}
    (OUT/'receipt.json').write_text(json.dumps(receipt,indent=2));print(json.dumps(receipt));browser.close()
