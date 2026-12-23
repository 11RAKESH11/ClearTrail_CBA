# Test data for the fraud ring finder

The ring finder looks for groups of customers who move money together. This page explains the simulated banks it is built and tested on, and how they were checked. No real customer data is used.

## How a bank is made

The [model's training data](ml-training-data.md) has only one suspicious pattern with several customers: a circle that goes round once. That is too little to test a ring finder, so `apps/api/src/ml/ring-data.ts` adds groups to the same kind of bank. The model's own training data has not changed.

1. Every customer gets the same ordinary life for 180 days as in the training data.
2. Customers picked at random form 12 rings, two of each kind below. They keep living normally as well.
3. Another 12 groups do something innocent that moves money in a similar way.
4. The bank also has 40 suspicious and 40 innocent events from the training data, so alerts appear for other reasons too. Four of each are circles between several people, and count as groups.

A bank has 600 customers, about 130,000 transactions, 16 rings and 16 innocent groups. A ring has 3 to 8 members.

| Ring | What happens | Innocent group | Every month | Once |
| --- | --- | --- | --- | --- |
| Collector network | Helpers pay in cash and pass it to one person, who sends it away | Pooled costs | Flatmates pay one person, who pays the rent | Relatives pool savings for a house |
| Layered chain | Money hops from person to person, and each keeps a little | Family support | A parent passes part of the money to a child | A college fee travels through the family |
| Repeating circle | The same money goes round two to four times | Friends fund | A savings club pays a different member | Friends pay one person for a trip |
| Split and rejoin | One person splits money between helpers, who all pay the same person | Family spending | Relatives get housekeeping money and use one shop | Relatives each pay part of a wedding bill |
| Cash-out crew | One person pays helpers, who take the money out as cash | Staff pay | An owner pays the staff | Helpers at one event are paid |
| Fake trade | The same money keeps moving between a few businesses | Trading partners | Businesses buy from each other | One large order passes between businesses |

Each ring is one of three versions:

- **Fast:** money is passed on within about a day.
- **Slow:** everyone keeps the money for at least three days.
- **Small:** every transfer between members is under ₹10,000, among ordinary payments between friends.

To keep the test fair, nobody belongs to two groups. The added rings and innocent groups use overlapping amounts and sizes, the same mix of stated reasons and the same share of night payments. Answers are written to a separate file.

## Checks

**Everyday activity.** Every labelled payment is hidden, and a classifier tries to find ring members from the rest of their activity. A fair bank scores about 0.5, the same as guessing. Unused accounts are left out, because they can never be in a ring.

| Bank | Score |
| --- | ---: |
| `rings-dev-1` | 0.51 |
| `rings-dev-2` | 0.60 |
| `rings-dev-3` | 0.53 |
| `rings-dev-4` | 0.50 |

**One simple fact.** This asks whether a single fact about a group tells rings from innocent groups, over all four banks. A score of 1.0 would mean the finder could pass its test without following any money.

| Fact | Score |
| --- | ---: |
| Usual hours between payments | 0.73 |
| Largest transfer | 0.67 |
| Money moved | 0.65 |
| Members | 0.59 |
| Days from first to last payment | 0.59 |
| Transfers between members | 0.54 |

## Reproduce

Run from the repository root with Python 3.11 or later and scikit-learn installed. The `ml-data` folder is not committed, and one bank takes about 30 MB. The commands do not overwrite existing files.

```sh
npm run ml:data -w @cleartrail/api -- --rings --seed rings-dev-1 --prefix ../../ml-data/rings/dev-1
python apps/api/src/ml/ring_data_check.py --prefix ml-data/rings/dev-1
```

The tables above use four banks. Make `rings-dev-2` to `rings-dev-4` the same way and list all four after `--prefix`.

Banks named `rings-dev-` are for building the finder. The banks `rings-test-1` to `rings-test-12` were used once, for the [final test](ring-finder-results.md). They must not be used to change the finder, and another test needs new banks.

## Limits

- The team designed the rings and the innocent groups. Results on these banks do not show how the finder would perform at a real bank.
- About 13% of customers are in a ring, far more than in real life. A realistic share would leave too few rings to measure.
- Real rings can share members, replace them, or mix several patterns. These do not.
- The bank cannot see where money goes after it leaves, so every trail ends at cash or an outside account.
