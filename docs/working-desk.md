# Working Desk preview

The office still exists. The new entry point is the desk: a small inbox for decisions, deliveries and blocked work, plus a commission form. A commission is a normal task with an acceptance condition, not another copy of a conversation.

1. Create a commission with an owner and a verifiable outcome. It stays idle until dispatched.
2. Dispatch targets one eligible agent by ID. Commission runs do not auto-relay text mentions; normal rooms still support chat collaboration.
3. A reply, failure or pending approval cannot by itself enter review. A delivery receipt provides text or a link for a human to check; it is not independent proof that a link or claim is valid.
4. Blocked tasks can be handed to another eligible agent by the user, preserving the original brief and reference to the previous agent's reply. Handing off never runs the next agent automatically.
5. Attach up to four reference images when creating a commission. The files are stored locally and passed as part of the dispatch; vision-capable adapters read supported images. In the review tray you can manually attach up to four local images from an external tool as a version. The source is labelled manual; it is not attributed to an agent.
6. The desk opens the delivery review directly. Read results, open submitted links explicitly, compare the previous version side by side, and accept or return the current version with a narrow revision request. Accepted and rejected versions keep their notes. Acceptance of an older receipt cannot close a newer one.

Try with Node 22.13+ (Node 24 used for verification): `npm ci`, then `npm run build` and `npm start`. Add a Mock agent in Agent Studio for the no-key demo. Its delivery is explicitly a fixture, not a report about external work. Use a separate data directory when evaluating the branch alongside an existing installation.

Not yet in this preview: agent-to-agent claim acknowledgement, agent-originated file uploads and pixel-level visual diffs, and a richer visual office projection. Existing integrations are not a substitute for testing external provider behavior.
