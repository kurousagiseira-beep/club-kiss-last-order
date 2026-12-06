# CLUB KISS release gate

Status: staged, not approved for production.
- Integrated Firestore emulator tests passed (run 47642119895).
- Preserve current Firebase project, API endpoints, inventory access for both roles, and existing records.
- Before publishing, export current Firestore rules and data, record current GitHub commits and Cloudflare deployment version.
- Verify photo staff reception/new visit notification, admin notification and customer QR occupancy with the deployed Worker and staged clients. Do not deploy Worker independently of compatible clients.
- Verify billing preview in a separate test Firebase project: staff sign-in, existing items, order retry, checkout/supplies/help, admin move/close/reopen, old order linking, archive, logout, 18:00 rollover.
- Resolve legacy-client compatibility: candidate rules reject old product order writes without visit IDs and existing writes without revision. Do not publish candidate while old clients are active.
- Resolve stale visit draft, invoice completeness, server-side day validation and old orders without prices before release.
- Cutover only after test pass and confirmed backups; stop order entry during coordinated client/rules switch.
- Rollback: restore prior rules, prior client commits and Worker version together; preserve new records and reconcile any orders entered during cutover.
- Actual production Firebase rules and Worker deployment cannot be verified from GitHub alone.
