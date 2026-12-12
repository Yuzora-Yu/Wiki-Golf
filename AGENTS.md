# WikiGolf working agreement

- Work in this repository, not the unrelated music application in the chat's saved CWD.
- Keep game rules in `shared/`, room authority and Wikipedia access in `worker/`, browser UI in `src/`.
- Validate moves against actual article links on the server. Never accept client-supplied strokes, clocks, placements or win claims.
- Persist room state in SQLite. Re-read it after external I/O before applying a move. Keep secrets and opponents' paths out of public snapshots.
- Sanitize all Wikipedia HTML before inserting it. Preserve article/revision/history/license attribution. Do not commit fetched Wikipedia article dumps to Git.
- No paid AI service, required user account or payment. Do not describe hosting as unlimited or change an account's billing plan.
- Maintain PC/mobile layouts, keyboard access and reduced-motion support.
- Before delivery, run `npm run check` and the relevant Playwright scenarios with local Worker/frontend servers. Do not claim Internet-hosted multiplayer was verified from local-only tests.
- Do not modify the main portal, game portal, or an existing game's production deployment as a side effect of this game's work.
- Keep implementation reports and screenshots in `development_notes/YYYY-MM-DD/`.
