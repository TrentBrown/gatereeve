# Offline Bun interoperability

The actual converter ran twice on each of the two authorized pairs of Git blobs. Repeated lock bytes matched. The test helper loaded each temporary package-lock with npm Arborist in offline mode and checked its inventory against the original text lock. Scripts and audit were disabled. Temporary targets were removed by the owned scratch helper.

| Observation | Base | Head |
|---|---:|---:|
| Matched package locations excluding the root | 324 | 324 |
| Matched edge declarations | 451 | 451 |
| Absent optional peers among those declarations | 34 | 34 |
| Runtime packages | 132 | 133 |

All location, name, version, integrity, binary map and platform assertions passed. Each declared request had the expected type and destination or the expected absent optional peer. Independent traversals confirmed development, optional, peer and shared flags. The original package tuples were identical. The sole package promoted from development to runtime was the expected direct dependency at the same release.

These are aggregate observations from private inputs. The public synthetic tests exercise the same reader with conflicting equal requests and a direct promotion. They can be repeated without the private project. No live service behavior was tested.

The dedicated runner check uses `node cli/scripts/check-bun-pair.js` with a privately inherited reference. The reader verifies both revisions and the expected direct package and release before emitting counts. This local check must run again for hosted CI qualification.
