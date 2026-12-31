# Studio guide — your first visual story

This guide is for a human creator using the current **English** Studio interface. You do not need an AI account, programming experience, or private artwork. Complete the [Windows quick start](../README.md#quick-start-windows-x64) first. Use the original public [cactus sample](../examples/public/cactus.png). It is included as a PNG and loads automatically in this edition; the earlier public snapshot may display its historical sample label, **Julio César**. You can also use **Open image** to choose your own trusted PNG/JPEG.

The workspace has three levels. A saved project is editable; a delivered image/video is not a substitute for that project.

| Workspace | What you create | Editable file |
| --- | --- | --- |
| Illustration | One drawing, mask, native strokes, color and drawing order | .trazo |
| Scene | A framed composition of one or more prepared Illustrations with timing, camera, audio and captions | .scene |
| Story | Several complete Scenes in a single sequence, with transitions | .story |

Save your own copies and exports outside the application folder. The shared header contains Open, Save, Undo/Redo, title and workspace switching. Save is confirmed only after the browser verifies a file write; when a download fallback is used, verify the file yourself and retain the Unsaved guard. Do not rely on an open browser session as your backup.

## 1. Illustration: from raster image to a drawing

The left **Workflow** has five stages: **Prepare**, **Strokes**, **Color**, **Animate**, and **Deliver**. The center is the viewer; tools for the selected stage are on the right. The header switches between Illustration, Scene, and Story. You can move between stages without creating a new project.

### Correcting ink and ordering the drawing

1. Open **Prepare → Ink**. Drag the orange divider to compare the effective mask with the original. Black in the mask is the ink that will become drawing paths. Check the cactus outline and inside marks.
2. Keep the default detector for the clean cactus (the mask must actually look correct). For your own image, adjust **Ink threshold** and **Ink selection** if marks are lost or dark fills are mistakenly selected. Black/gray and magenta are supported. Reserve magenta for strokes if using magenta ink mode.
3. If necessary use **Prepare → Correct** for local mask corrections. Review the result again. Mask edits are not yet vector strokes.
4. Click **Generate layers**. Wait for it to finish. In the baseline public sample test, the unmodified cactus produced 14 strokes at 800 × 600 px; different parameters or versions may produce different results.
5. The workspace opens **Strokes → Generate**. Check the rendered result against the master. If you change the mask or construction settings, **Update strokes** is an explicit new extraction; older manual ordering may need review.
6. In **Strokes → Organize**, read the [hands-on strokes exercise](tutorial-trazos.md) to choose zones, order and direction. In **Color**, inspect the color layer and correct it if needed. Do not treat successful extraction as artistic approval.

### Zones, groups, and drawing policies

A **stroke** is one editable path drawn by the engine. A **zone** is a primary collection of paths; a stroke belongs to at most one zone. A **group** is a named selection and may overlap other groups. A **pass** is a drawing priority (main/detail/microdetail). **Sequence** is the actual ordered list of paths.

**Suggest zones** proposes geometric regions, not guaranteed recognizable objects. **Show zones** overlays inspection colors, not export colors. Select paths or a zone and correct membership or reorder where necessary. **By object** draws the zones in list order; **By pass** groups path priorities; **Manual** retains the manual sequence. A pending order warning means the current list is unchanged until **Update order** is applied. These operations are reversible; do not assume reorganizing groups changes path geometry.

### Selecting with the lasso

In **Strokes**, use the lasso tool beside the canvas to select entire paths; Shift can add and Alt can subtract. Selection does not delete a stroke. Check the highlighted paths before changing group/zone or sequence. Use undo if an edit does not produce the intended result. For advanced controls use **Inspection**, **Repair**, and **Compact** inside Strokes.

### Adaptive compaction alternatives

**Compact** can calculate geometric alternatives without immediately changing the active drawing. Compare the candidate with the reference using the visual tools; examine detail, shape loss and warnings before choosing. Keeping the original state is a valid result. Applying a state changes editable geometry, so save a reviewed copy before experimenting. For an AI production, the installed [production procedure](produccion-autonoma.md) makes evaluation after organization mandatory unless the owner explicitly excepts it.

### Exporting a preview

1. Open **Animate → Playback**; play the drawing and move the playback position to inspect it. Check the hand and color reveal. Adjust only the settings you understand, then preview again.
2. Save your work via the header **Save project** (disk icon). Name the download, for example Cactus.trazo. Open it again with **Open project** (folder icon); the editable source, mask, strokes, color and settings are restored.
3. Open **Deliver → Quick preview** for a lightweight GIF. **Deliver → Image** exports a composed PNG; **Deliver → Layers** contains working-file exports including SVG and the distinction between original and edited layers. **Deliver → Video** is the professional MP4 export, if its encoder is available. See [output choices](#4-output-choices).

## 2. Scene: compose and direct a short shot

1. Open **Scene** in the header. Click **Add Illustration** and select your saved Cactus.trazo. Import only prepared Illustrations with strokes; the Scene retains their editable documents.
2. Under **Output → Format**, choose **16:9 · Landscape**, **9:16 · Portrait**, **1:1 · Square**, or **Custom**. Use **Apply format** to commit a changed format. For a first Story, keep both Scenes at the same format (1920×1080 at 30 fps is a useful landscape choice).
3. Select the Illustration on the canvas or in **Layers**. Move or scale it to fit, using its handles and the element properties. **Fit**, the +/− controls, Ctrl+wheel and Space+drag change editor framing, not the output camera.
4. Click **Create timeline**. Visual layer order and drawing order are separate. Select the drawing clip to adjust its **Start (s)** and **Clip (s)**; **Scene (s)** is the total duration. Apply changes with **Apply timing**. For this exercise keep the default short timing.
5. Press **Play**, or move **Position** and click **View frame** to inspect a particular moment. The scene may take a little time to prepare. **Scene PNG** is a static composition export, not a moving video.
6. When the shot looks right, enter a name in the **Scene** field and click **Save scene**. Save Cactus-01.scene and reopen it with **Open** to verify its contents. Make a second short Scene with the same format (you can reopen the first, change the name or composition, and save a separate Cactus-02.scene download).

Fresh Scenes use automatic camera framing. Placing illustrations creates ordinary drawing clips and fixed camera shots. Select a shot to adjust its crop directly, Fit selection, Full paper or Match previous. Camera moves use existing gaps; adjacent drawings cut. Enable **Final overview** only with at least 1.8 seconds of unused trailing time (0.8 seconds movement and at least 1 second hold). It fits artwork still visible on the final frame; it does not extend the scene or retime audio. Use Manual mode for explicit native keyframes. A populated legacy scene without automatic ownership opens in Manual mode unchanged.

Optional direction tools in the Timeline include **Split clip**, **Split by zones**, **Merge clips**, native entrance and exit modes, hold timing, camera keyframes, **Voice** and **Music** import, and **Import SRT / TXT** for subtitles. Review timing and safe placement before export. TXT imports estimate timing across the specified range; they do not recognize speech. SRT imports use its timecodes. Audio import needs the local FFmpeg tools.

## 3. Story: assemble the sequence

1. Open **Story**. Click **Add scenes** and select the two .scene files. Both must match the first Scene's actual dimensions and 30 fps.
2. Order the Scene cards using drag and drop or **Earlier** / **Later**. Click the transition button between the two Scene cards; select **Cut**, **Fade through black**, **Fade through white**, **Crossfade**, or a directional push. Set the duration (0.5 seconds is the default), review the explicit added time, then apply. The inserted interval preserves the original Scene frames and audio, with silence during the transition. Old per-side fades retain their prior timing and remain editable.
3. Move the Story timeline playhead and use **View frame** or **Play** to check the sequence. Preview can briefly buffer when preparing a different Scene.
4. Name the Story and choose **Save story**. Reopen the saved .story with **Open** to verify both Scenes and their sequence. To edit a constituent Scene, select its card and use **Download .scene**, edit it in Scene, save it and use **Replace scene** in Story.
5. The **MP4** button exports the complete native sequence with any embedded Scene audio and captions. Do not discard the .story project after export.

## 4. Output choices

| Output | Where | Important limit |
| --- | --- | --- |
| Editable .trazo / .scene / .story | Save in the corresponding workspace | Reopen before calling the work complete; keep original project files. |
| SVG and layer PNG | Illustration → Deliver → Layers | Original versus edited layers are not the same. |
| Professional PNG | Illustration → Deliver → Image | HD, Full HD, QHD, 4K and Custom presets. Aspect ratio controls actual pixels; at most 4096 px per side and 16,777,216 pixels. |
| Quick GIF | Illustration → Deliver → Quick preview | Lightweight review, not a 4K video or an editable project. No FFmpeg needed. |
| Professional MP4 | Illustration → Deliver → Video | HD through 4K UHD presets, 24/25/30/60 fps, even dimensions, at most 4096 px per side and 16,777,216 pixels. Actual dimensions follow the aspect ratio and settings. Needs FFmpeg/ffprobe with libx264. |
| Scene PNG / native MP4 | Scene PNG / Timeline MP4 | Static PNG uses the Scene composition. Native MP4 is 30 fps, even dimensions, max 1920-pixel long edge and 2,073,600 pixels (Full HD), up to 600 frames (20 s). The editable Scene timeline can be longer (up to 18,000 frames); export cannot exceed its own limit. |
| Native Story MP4 | Story → MP4 | Same Full HD and 30 fps output constraints; max 24 Scenes, each up to 600 frames, total up to 9000 frames and 64 MiB exact serialized Story bytes. This is an admission limit, not a measured five-minute production guarantee. |

**4K applies to the Illustration professional image/video controls, not native Scene or Story MP4.** FFmpeg, ffprobe and libx264 are separately installed tools. Editing, PNG, SVG and GIF remain available without them. Audio import and native audio/video delivery require the external tools. Preview size or viewport zoom does not set the final export resolution. Check actual output dimensions, duration, framing and quality with your intended destination in mind.

## Working safely and recovering

The interface follows the system theme until you choose another. Use the theme switch and **Focus mode** for more room. At smaller viewports the **Layers** and **Settings** drawers provide panel access. The drawing itself is not recolored by interface theme or inspection overlays. Many controls have labels and keyboard shortcuts; accessibility testing is not a certification of every workflow.

If an operation fails, wait for the real status message before trying again. Undo/redo is available for document edits; save copies before replacing or regenerating artwork. A generation failure does not certify the old result as current. Distinguish pending changes from a fresh generated result. Use **Open project** / **Open** to restore a saved copy. If the local service is unavailable, check the launcher console and its actual printed URL (not always port 8765).

For technical details see [animation playback](animation-playback.md), [project persistence](project-persistence.md), [professional PNG](exportacion-png-profesional.md), [mask export](exportacion-mascaras.md), [production acceptance](aceptacion-producciones.md), or [Headless engine contract](../studio/headless/ENGINE-CONTRACT.md). Historical private examples and screenshots are not included in this public source release.
## Current artist workspace and deliveries

- Illustration: broad detected ink may produce a non-blocking advisory. Inspect the mask before extraction; an advisory is not an art-quality verdict. In Strokes, use the bounded stroke list with the selected stroke details visible. Deliver keeps the video action near its settings and can reuse eligible preview settings; preview and export remain separate.
- Scene: select a layer or a timeline item to access its context-specific inspector. Resize the timeline divider or use its inner scroll to keep the canvas useful. Editor zoom does not change the paper or camera. A Draw element can use a native drawing hand, separate from Entrance and Exit motion.
- Scene and Story: **View frame** previews a selected moment; **PNG frame** delivers its native output, **Check MP4** verifies native preflight, **MP4** exports subject to documented limits. **GIF preview** selects a silent 10-fps preview interval (up to 15 seconds and 640-pixel long edge); it is not the final MP4.
- Save uses the file picker when available. Cancel does not replace the project, and a failed write preserves unsaved edits. A download request alone is not proof of persistence; reopen the file to verify it. Project capacity shows exact editable document bytes; trimming audio does not discard the embedded source. Remove an unused library asset explicitly only when no element references it.
