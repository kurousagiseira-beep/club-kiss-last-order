# Billing synchronization migration

Existing collections and API URLs remain unchanged. Do not deploy until rules and client integration are tested together.

New collection: club_kiss_billing/{businessDay}_{table}. Fields: day, table, staff, plan, guests, nominations, unitPrices, revision, state, updatedAt. Keep existing order items in club_kiss_existing and sent orders in club_kiss_orders; do not duplicate authoritative quantities. Unsent carts remain device-local.

Staff may read billing and update draft calculation fields only; administrator alone may move or close a table. Enforce roles in Firestore rules, not just UI. All shared updates use transactions with expected revision. Seat moves must check destination occupancy and move shared existing items atomically with billing state. Closing must preserve sent order history, prevent stale writes and retain a closure revision. Never silently migrate conflicting local drafts or prices. Require explicit review when local and shared values differ.

Business day: 18:00 JST boundary. Test two-device conflicts, offline reconnect, stale revisions, close/reopen, seat moves, price overrides, legacy records, role denial and rollback. Deploy additive rules first, then tested client; preserve old data. No automatic production migration in this commit.
