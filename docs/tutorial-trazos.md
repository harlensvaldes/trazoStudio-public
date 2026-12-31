# Strokes tutorial — organize the public cactus

This short exercise uses the current English interface and the included [original cactus PNG](../examples/public/cactus.png). No external art, private screenshots, or prebuilt project is required. Start the local Studio using the [README quick start](../README.md#quick-start-windows-x64).

**Goal:** inspect a real editable drawing, decide what appears first, preview it and save a .trazo that you can use in [Scene and Story](guia-studio.md).

## 1. Prepare and generate

1. Go to **Illustration → Prepare → Ink**. The cactus loads as the sample; an older public build may call it Julio César. Alternatively open cactus.png using **Open image**.
2. Drag the orange divider to compare the effective mask with the master. Check that the outline, inside marks and pot are included, and colorful fills do not become false ink.
3. Click **Generate layers**. Wait until the status shows finished strokes. The baseline screenshot-free exercise produced 14 strokes at 800 × 600 px. This is an observed baseline, not a number to force.

## 2. Understand the drawing order

Open **Strokes → Organize**, then click **Suggest zones**. Enable **Show zones**. The baseline cactus generated three geometric zones; your settings may produce a different number. Click a suggested zone or a visible path to see the selected members; the colored overlay is only for inspection.

A stroke is an editable path. A zone is a primary set of strokes; a group can overlap other groups, and a pass is a priority. The sequence is the actual ordered list that the player follows. Suggested zones come from geometry rather than reliable semantic recognition. For a small drawing like this cactus, the proposal may already be sufficient or may combine parts you want to separate.

If needed use **New zone**, the selection tools or lasso to correct the organization. Ensure every stroke belongs to the intended drawing sequence, including small details. Inspect **Strokes → Inspection** for individual path selection and properties; avoid deleting paths merely to simplify the list.

## 3. Apply an intentional order

Choose **By object** if you want to complete one zone before the next, or **By pass** to group main, detail and microdetail priorities. **Manual** gives direct sequence control. Reordering zones and selecting strokes are not the same as applying an order. If the notice says **Drawing order needs updating**, click **Update order**. Inspect the result in **Animate → Sequence** and use undo if a change was wrong.

## 4. Preview and keep the editable result

Switch to **Animate → Playback** and play the animation. Check the order, details, color reveal and drawing hand. Pause or seek as needed. Save the project with **Save project** (header disk icon), then reopen the downloaded .trazo with **Open project** (folder icon). The original image and editable stroke data should still be there.

For a lightweight review, use **Deliver → Quick preview** (GIF). For edited SVG/PNG layers, use **Deliver → Layers**; choose edited rather than original when you want current edits. **Deliver → Image** and **Deliver → Video** offer professional outputs. See [output choices and limits](guia-studio.md#4-output-choices).

## 5. Continue

Take your saved .trazo into [Scene](guia-studio.md#2-scene-compose-and-direct-a-short-shot), create two short shots, then [Story](guia-studio.md#3-story-assemble-the-sequence). A video or PNG is an output; the .trazo/.scene/.story files are how you preserve the editable work.

For an AI-assisted workflow, the [engine contract](../studio/headless/ENGINE-CONTRACT.md) and [production procedure](produccion-autonoma.md) describe additional mandatory evidence and adaptive compaction evaluation. They do not impose unattended artistic decisions on a human using Studio.