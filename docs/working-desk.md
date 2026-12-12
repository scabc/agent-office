# Working Desk preview

The desk toolbar has a collapsed live office summary. Open it for a small work-state view and task shortcuts; the full pixel office remains one click away. The desk is the main entry point: a small inbox for decisions, deliveries and blocked work, plus a commission form. A commission is a normal task with an acceptance condition, not another copy of a conversation.

1. From Working Desk, choose an eligible owner and dispatch directly, or save a draft without running it. If dispatch fails after creation, the desk keeps the existing task link instead of creating a second task.
2. Dispatch targets one eligible agent by ID. Commission runs do not auto-relay text mentions; normal rooms still support chat collaboration.
3. A reply, failure or pending approval cannot by itself enter review. A delivery receipt provides text or a link for a human to check; it is not independent proof that a link or claim is valid.
4. Blocked tasks can be handed to another eligible agent by the user, preserving the original brief and reference to the previous agent's reply. Handing off never runs the next agent automatically.
5. Attach up to four reference images when creating a commission. The files are stored locally and passed as part of the dispatch; vision-capable adapters read supported images. In the review tray you can manually attach up to four local images from an external tool as a version. The source is labelled manual; it is not attributed to an agent.
6. The desk opens the delivery review directly. Read results, open submitted links explicitly, compare the previous version side by side, and accept or return the current version with a narrow revision request. Accepted and rejected versions keep their notes. Acceptance of an older receipt cannot close a newer one.

Try with Node 22.13+ (Node 24 used for verification): `npm ci`, then `npm run build` and `npm start`. Add a Mock agent in Agent Studio for the no-key demo. Its delivery is explicitly a fixture, not a report about external work. Use a separate data directory when evaluating the branch alongside an existing installation.

Not yet in this preview: automatic agent-to-agent claim acknowledgement, non-CLI automatic image delivery and pixel-level visual diffs, and a richer visual office projection. Existing integrations are not a substitute for testing external provider behavior.

## Automatic delivery from a local CLI

When creating a commission, check **交付必须有图片**. A local CLI receives a fresh temporary output folder in its run prompt, without changing its working directory or permission mode. Ask it to write one to four PNG, JPEG, WebP or GIF files, and to list only the names in the final receipt:

```text
OFFICE_RECEIPT: {"kind":"deliver","evidence":"Updated the title.","files":["cover.png"]}
```

Agent Office validates the files and copies them to its local attachment store before the version becomes reviewable, then removes the temporary directory on normal settlement. If the files are missing, invalid, or the CLI cannot write to the folder, the task remains out of the review queue. Use the manual import route when the chosen tool cannot write there; do not expand sandbox permissions to fix it. This is an intake boundary for the app, not a sandbox for an already-authorized CLI. The exact CLI and its sandbox configuration still matter.

### One-line commissions

The desk suggests acceptance text locally from explicit constraints, formats, and quantities already present in the brief. You can adjust it; if nothing concrete is found it asks you to write the condition. No extra model request is made. A commissioned agent can ask a material question by returning a wait receipt with `question:true`, and optional `options` (2–3 short answers). Answer from the desk to save the reply on the existing task and run the same assignee again. This starts a new turn on that commission, not a suspended process resume. Answering does not alter approvals.

### Independent review (two-step preview)

Optionally choose a second agent before dispatch. Once production submits a version, open the delivery tray and choose **送交复核** to send the original criteria, reference images and that version to the reviewer. An independent review receipt is required before human acceptance; an agent recommendation is not human sign-off. An offline reviewer, duplicate request, or interrupted run does not replace production and never automatically re-runs it. Choose **只重试复核** after a blocked run. If needed choose **保留此版 · 换复核员** to select another eligible online reviewer. This preserves the artifact and attempt log, clears automatic handoff, and does not send anything until you choose **送交复核** again. A stale attempt cannot overwrite a new one. Image review can be sent through compatible API adapters; the Codex CLI preset supports image inputs on the production side only. This is a transport capability, not proof that the selected model saw or understood an image. The review runner does not execute proposed Office actions. Local CLI permissions remain those configured by the user; choose a suitable restricted reviewer.

### Position-specific image feedback

Open a current image delivery, enable **在图上批注**, then click the image (keyboard activation adds a center point). Add text to each pin and return the version. Points are stored as normalized image coordinates, bound to the submitted attachment and receipt. The old version retains its pins in comparison; they are not mapped onto a new crop or image. The next production run receives image names, positions and feedback in its brief. Compatible API adapters and the Codex preset also receive the pinned originals. Codex receives private temporary image files with its native image argument; the app cleans up those copies after the turn and does not broaden CLI permissions. Other local CLI presets do not receive the original attachment through this path. This does not imply layer recognition or an automatic localized edit.

An optional, explicit text-only automatic handoff is available for a chosen local CLI reviewer. It starts once after a successful production delivery, not after a reply without a delivery, and does not automatically retry or accept. Image deliveries and API-based review retain the manual handoff. A CLI labelled local may use its own provider; check its configuration before routing private content.

The UI labels delivery, independent advice and human acceptance separately. Local-first workspace storage does not promise local model inference: configured CLIs and API adapters may forward the authorized materials to their provider. The no-key walkthrough is still text-only. Image integration tests use deterministic local fixtures; they are not a certification of live vision models.
