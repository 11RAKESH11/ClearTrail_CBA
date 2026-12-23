# Fraud ring finder: test plan and results

**Outcome:** the finder passed. On 12 new banks it found 166 of 192 rings. The best simple method found 131 and opened about twice as many innocent groups. The app uses the finder as advice only. It is weak on collector networks, so the rules must keep covering those.

## How the finder works

The finder looks for groups of customers who pass the same money along. It reads payments only, without [refunds](fraud-reports.md) made by the bank. It never sees alerts, scores or the answers, and it changes nothing in the bank.

1. **Hand-overs.** Money reaches someone, and within nine days at least 80% of it leaves again in one payment. This also happens by accident, so each hand-over is weighed by how unlikely it is. The finder works out how often that person makes payments of that type and size anyway, from their own past and from the bank's average. A person who often sends ₹20,000 gives weak evidence. A person who never does gives strong evidence.
2. **Trails.** The payment that ends one hand-over can start the next one, so the money is followed from person to person. Each further step must have had at most a 1 in 20 chance of being an accident. A whole trail must have had less than a 1 in 2,000 chance.
3. **Groups.** Trails that pass through the same person within a week belong together. Groups need at least three people. The strongest come first.

Every group comes with its trails, so an investigator can check each payment behind it.

The code is in `apps/api/src/ml/ring-finder.ts`.

## Test plan

This section was written before any test bank was made.

**Question.** Does the ring finder show an investigator more real rings than a simple method does, for the same amount of work?

**Data.** Simulated banks from the [ring test data](ring-test-data.md). Each has 16 rings and 16 innocent groups that move money in a similar way.

| Use | Banks |
| --- | --- |
| Building the finder and choosing all settings | `rings-dev-1` to `rings-dev-12` |
| Final test, run once | `rings-test-1` to `rings-test-12` |

**Methods compared**

1. **Ring finder**, as described above.
2. **Large transfers.** Customers who sent each other ₹20,000 or more in the last 90 days are linked. Linked customers form groups, ranked by money. Groups of more than eight lose their smallest links until they come apart.
3. **Joined alerts.** The same, but only between two customers who both have an alert. It uses 60 days and ₹30,000, ranked by alert score.

Methods 2 and 3 are the best of 270 simple versions tried on the practice banks, without alerts and with them. The ring finder has to beat a well-tuned simple method, not a weak one.

**How an investigator is played.** The investigator looks at the list five times: after days 60, 90, 120, 150 and 180. Each time they open the four highest groups they have not opened before. A method sees only what happened before that day.

**How groups are counted**

- A ring is found when an opened group matches it: at least half of all the people in either are in both. Only members who were active by that day count, and there must be at least three.
- A ring counts once, however often it is opened.
- A group that matches one of the 16 innocent groups counts as an innocent group opened.

**Pass mark.** The finder passes only if all three are true:

1. It finds more rings than large transfers, and the 95% interval for the gain per bank is above zero.
2. It finds more rings than joined alerts, and the 95% interval for the gain per bank is above zero.
3. It opens no more innocent groups than large transfers.

If it fails, the result is published and the finder stays out of the app.

**Also reported, but not part of the pass mark**

- Rings found of each version and each kind.
- How many members of the found rings had never had an alert.

## Practice results

These figures were used to choose the settings, so the final test is likely to be harder. The 12 practice banks have 192 rings.

| Method | Rings found | Fast, of 52 | One lap, of 48 | Slow, of 44 | Small, of 48 | Innocent groups opened | All groups opened |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Ring finder | 174 | 51 | 44 | 34 | 45 | 33 | 227 |
| Large transfers | 137 | 51 | 43 | 43 | 0 | 67 | 237 |
| Joined alerts | 123 | 51 | 38 | 34 | 0 | 48 | 189 |

- **The settings are not finely balanced.** Changing one at a time gave 167 to 174 rings. The one exception was waiting at most four days instead of nine, which gave 148 because it missed most slow rings.
- **An earlier version was worse.** It compared each hand-over with all of a person's payments, including shopping and rent. It found 164 rings, and only 25 of the 44 slow ones. Comparing with payments of the same type fixed most of that.
- **The simple methods miss every small ring,** because those transfers are below their limit. Lowering the limit let in so many ordinary payments that they found fewer rings in total.

## Results

The final test was run once, on 22 December 2026. The full output is in [ring-finder-results.json](ring-finder-results.json).

**Decision: the finder passed all three parts.**

| Pass mark | Result |
| --- | --- |
| Finds more rings than large transfers | Met. 2.9 more per bank; the 95% interval is 1.9 to 3.8 |
| Finds more rings than joined alerts | Met. 4.3 more per bank; the 95% interval is 3.3 to 5.5 |
| Opens no more innocent groups than large transfers | Met. 34 against 67 |

| Method | Rings found, of 192 | All groups opened | Innocent groups | Groups that match nothing |
| --- | ---: | ---: | ---: | ---: |
| Ring finder | 166 (86%) | 218 | 34 | 17 |
| Large transfers | 131 (68%) | 237 | 67 | 39 |
| Joined alerts | 114 (59%) | 183 | 52 | 16 |

The finder did better than large transfers on 11 banks and worse on one.

**Customers nobody had flagged.** The groups it showed for these rings had 807 ring members. Of these, 283 (35%) had never had an alert.

### By version and kind

| Version | Rings | Ring finder | Large transfers | Joined alerts |
| --- | ---: | ---: | ---: | ---: |
| Fast | 50 | 50 | 48 | 44 |
| One lap | 48 | 42 | 39 | 33 |
| Slow | 45 | 30 | 44 | 37 |
| Small | 49 | 44 | 0 | 0 |

| Kind | Rings | Ring finder | Large transfers | Joined alerts |
| --- | ---: | ---: | ---: | ---: |
| Layered chain | 24 | 24 | 13 | 12 |
| Repeating circle | 24 | 24 | 13 | 11 |
| Fake trade | 24 | 24 | 17 | 14 |
| Cash-out crew | 24 | 23 | 15 | 12 |
| Split and rejoin | 24 | 18 | 15 | 14 |
| Collector network | 24 | 11 | 19 | 18 |
| Circle that goes round once | 48 | 42 | 39 | 33 |

### What the test showed

- **It is very good at following money from hand to hand.** It found every layered chain, repeating circle and fake trade.
- **It is weak on collector networks.** Several people pay one person, who sends the total away. That payment matches none of the amounts that came in, so the trails are short. It found 11 of 24, and large transfers found 19.
- **It finds rings that keep amounts small,** which both simple methods missed completely.
- **It misses a third of the slow rings.** Large transfers found almost all of them.
- **The two approaches add to each other.** The finder found 52 rings that large transfers missed, and large transfers found 17 that the finder missed. The finder is an extra pair of eyes, and does not replace the rules.
- **About one group in four was not a ring.** A group is a reason to look, never proof.

## What the strength means

Every group has a strength. It adds up how unlikely its trails are, beyond the least a trail needs. The app shows it as a word, because the number itself means little to a reader.

The words come from the 12 practice banks. Every group on the finder's list was counted once, when it first appeared at one of the five reviews.

| Shown as | Strength | Groups | Real rings |
| --- | --- | ---: | ---: |
| Very strong | 10 or more | 86 | 83 (97%) |
| Strong | 5 to 10 | 77 | 64 (83%) |
| Fair | 3 to 5 | 32 | 18 (56%) |
| Weak | 1 to 3 | 76 | 24 (32%) |

The counts are in [ring-finder-strength.json](ring-finder-strength.json), and a test checks that the app shows the same ones. Read them as a ranking, not as a promise:

- The practice banks were also used to choose the settings, so new banks may do slightly worse.
- Each practice bank has as many rings as innocent groups. A real bank would have far fewer rings, so more of its groups would be innocent.

## In the app

The Fraud rings page shows the groups for review. [Data pipeline](ml-data-pipeline.md#fraud-rings-in-the-app) explains how rings are saved, reviewed and pinned to a case. The finder in the app is the tested one, with the same settings. If it changes, `RING_FINDER_VERSION` must change too, and the new version needs a test on new banks before it is used.

## Limits

- Everything here is simulated by the team. The figures do not predict performance at a real bank.
- The practice and test banks come from the same generator with different seeds, so they share its habits. The person who built the finder also knew how the rings were made.
- The finder cannot see a hand-over that takes longer than nine days, passes on less than 80%, or is split into several smaller payments.
- Real customers may pass money on for ordinary reasons more often than simulated ones do. The finder would then open more innocent groups.
- An innocent group can look exactly like a ring, such as a family passing on a college fee. Only an investigator can decide.

## Reproduce

Run from the repository root. No Python or database is needed. Each command takes a minute or two and about 2 GB of memory.

```sh
npm run ml:rings -w @cleartrail/api -- practice --output ../../docs/ring-finder-strength.json
npm run ml:rings -w @cleartrail/api -- test --output ../../docs/ring-finder-results.json
```

`practice` prints the tables behind the settings and saves the counts for each strength. `test` refuses to run if the result file already exists.
