/** Core contributor statistics from bitshares/bitshares-core git history.
 *  Counted from origin/develop at e52a11d0, non-merge commits only, authors merged with the repository .mailmap.
 *  Author dates are converted to UTC.
 */

export type ContributorPeriodId = "p2015" | "p2016" | "p2019" | "p2021" | "p2024"

export interface ContributorCount {
  name: string
  commits: number
  additions: number
  deletions: number
}

export interface ContributorStat extends ContributorCount {
  alias?: string
  first: string
  last: string
  mainPeriod: ContributorPeriodId
}

export interface ContributorPeriod {
  id: ContributorPeriodId
  label: string
  from: string
  to: string
  commits: number
  additions: number
  deletions: number
  contributors: number
  topByCommits: ContributorCount[]
  topByLines: ContributorCount[]
}

export interface ContributorYear {
  year: number
  commits: number
  additions: number
  deletions: number
  contributors: number
  leaders: ContributorCount[]
}

export const CONTRIBUTOR_META = {
  "repository": "bitshares/bitshares-core",
  "branch": "develop",
  "commit": "e52a11d07fe98760e30c74d2c9495bbdc67f4e17",
  "commitDate": "2026-10-23",
  "firstCommitDate": "2015-06-08",
  "lastCommitDate": "2026-10-23",
  "allCommits": 6409,
  "mergeCommits": 1400,
  "nonMergeCommits": 5009,
  "contributors": 83,
  "additions": 373998,
  "deletions": 146635,
  "binaryFiles": 29,
  "shown": 30,
  "restContributors": 53,
  "restCommits": 99,
  "restAdditions": 1094,
  "restDeletions": 535
} as const

export const CONTRIBUTOR_PERIOD_LABEL: Record<ContributorPeriodId, string> = {
  p2015: "2015 and earlier",
  p2016: "2016–2018",
  p2019: "2019–2020",
  p2021: "2021–2023",
  p2024: "2024–2026",
}

export const CONTRIBUTORS: ContributorStat[] = [
  {
    "name": "abitmore",
    "commits": 1734,
    "additions": 90808,
    "deletions": 31562,
    "first": "2015-09-01",
    "last": "2026-10-23",
    "mainPeriod": "p2021",
    "alias": "Abit"
  },
  {
    "name": "Alfredo Garcia",
    "commits": 562,
    "additions": 35342,
    "deletions": 9175,
    "first": "2017-01-31",
    "last": "2020-05-21",
    "mainPeriod": "p2016",
    "alias": "oxarbitrage"
  },
  {
    "name": "theoreticalbts",
    "commits": 439,
    "additions": 26857,
    "deletions": 18080,
    "first": "2015-06-09",
    "last": "2017-08-24",
    "mainPeriod": "p2015"
  },
  {
    "name": "John M. Jones",
    "commits": 433,
    "additions": 23931,
    "deletions": 17577,
    "first": "2018-02-08",
    "last": "2020-05-25",
    "mainPeriod": "p2019"
  },
  {
    "name": "Peter Conrad",
    "commits": 379,
    "additions": 11724,
    "deletions": 25046,
    "first": "2015-06-19",
    "last": "2019-12-11",
    "mainPeriod": "p2016"
  },
  {
    "name": "Daniel Larimer",
    "commits": 330,
    "additions": 22128,
    "deletions": 14543,
    "first": "2015-06-09",
    "last": "2017-07-10",
    "mainPeriod": "p2015",
    "alias": "bytemaster"
  },
  {
    "name": "Nathan Hourt",
    "commits": 255,
    "additions": 113686,
    "deletions": 9229,
    "first": "2015-06-08",
    "last": "2019-10-24",
    "mainPeriod": "p2015"
  },
  {
    "name": "Vikram Rajkumar",
    "commits": 125,
    "additions": 5142,
    "deletions": 7974,
    "first": "2015-06-09",
    "last": "2017-06-14",
    "mainPeriod": "p2015"
  },
  {
    "name": "Eric Frias",
    "commits": 96,
    "additions": 7169,
    "deletions": 1445,
    "first": "2015-06-11",
    "last": "2019-05-02",
    "mainPeriod": "p2015"
  },
  {
    "name": "Valera Cogut",
    "commits": 82,
    "additions": 1128,
    "deletions": 914,
    "first": "2018-07-10",
    "last": "2019-06-17",
    "mainPeriod": "p2016"
  },
  {
    "name": "Michel Santos",
    "commits": 80,
    "additions": 13312,
    "deletions": 637,
    "first": "2019-08-30",
    "last": "2020-05-27",
    "mainPeriod": "p2019"
  },
  {
    "name": "Xiaodong Li",
    "commits": 68,
    "additions": 1903,
    "deletions": 1167,
    "first": "2018-02-25",
    "last": "2019-02-16",
    "mainPeriod": "p2016",
    "alias": "cifer"
  },
  {
    "name": "Fabian Schuh",
    "commits": 56,
    "additions": 5318,
    "deletions": 3744,
    "first": "2015-12-18",
    "last": "2019-08-05",
    "mainPeriod": "p2016"
  },
  {
    "name": "crypto-ape",
    "commits": 31,
    "additions": 505,
    "deletions": 282,
    "first": "2019-02-05",
    "last": "2019-10-04",
    "mainPeriod": "p2019"
  },
  {
    "name": "manikey123",
    "commits": 30,
    "additions": 2223,
    "deletions": 1284,
    "first": "2019-01-04",
    "last": "2019-08-21",
    "mainPeriod": "p2019"
  },
  {
    "name": "Christopher Sanborn",
    "commits": 28,
    "additions": 929,
    "deletions": 295,
    "first": "2018-06-28",
    "last": "2020-09-14",
    "mainPeriod": "p2019"
  },
  {
    "name": "lubos.ilcik",
    "commits": 23,
    "additions": 659,
    "deletions": 540,
    "first": "2018-01-20",
    "last": "2018-08-02",
    "mainPeriod": "p2016"
  },
  {
    "name": "Matias Romeo",
    "commits": 20,
    "additions": 1203,
    "deletions": 628,
    "first": "2017-01-27",
    "last": "2017-06-12",
    "mainPeriod": "p2016"
  },
  {
    "name": "albert",
    "commits": 19,
    "additions": 219,
    "deletions": 76,
    "first": "2017-10-18",
    "last": "2018-08-29",
    "mainPeriod": "p2016"
  },
  {
    "name": "OpenLedger",
    "commits": 17,
    "additions": 5129,
    "deletions": 1173,
    "first": "2018-11-06",
    "last": "2019-03-06",
    "mainPeriod": "p2016"
  },
  {
    "name": "Sigve Kvalsvik",
    "commits": 16,
    "additions": 16,
    "deletions": 16,
    "first": "2016-05-14",
    "last": "2017-05-22",
    "mainPeriod": "p2016"
  },
  {
    "name": "Ryan R. Fox",
    "commits": 14,
    "additions": 100,
    "deletions": 48,
    "first": "2017-05-12",
    "last": "2019-01-10",
    "mainPeriod": "p2016"
  },
  {
    "name": "Valentine Zavgorodnev",
    "commits": 14,
    "additions": 128,
    "deletions": 14,
    "first": "2015-07-22",
    "last": "2016-04-06",
    "mainPeriod": "p2016"
  },
  {
    "name": "Michael Vandeberg",
    "commits": 12,
    "additions": 1262,
    "deletions": 292,
    "first": "2015-12-10",
    "last": "2017-10-17",
    "mainPeriod": "p2016"
  },
  {
    "name": "James Calfee",
    "commits": 11,
    "additions": 65,
    "deletions": 50,
    "first": "2015-06-12",
    "last": "2016-02-09",
    "mainPeriod": "p2015"
  },
  {
    "name": "ioBanker",
    "commits": 9,
    "additions": 65,
    "deletions": 42,
    "first": "2019-11-20",
    "last": "2022-10-03",
    "mainPeriod": "p2021"
  },
  {
    "name": "Alexey Frolov",
    "commits": 8,
    "additions": 662,
    "deletions": 104,
    "first": "2019-03-22",
    "last": "2019-07-11",
    "mainPeriod": "p2019"
  },
  {
    "name": "takaaki7",
    "commits": 7,
    "additions": 257,
    "deletions": 35,
    "first": "2017-07-23",
    "last": "2017-08-20",
    "mainPeriod": "p2016"
  },
  {
    "name": "Taconator",
    "commits": 6,
    "additions": 887,
    "deletions": 90,
    "first": "2016-12-08",
    "last": "2017-08-31",
    "mainPeriod": "p2016"
  },
  {
    "name": "syalon",
    "commits": 6,
    "additions": 147,
    "deletions": 38,
    "first": "2020-07-24",
    "last": "2020-08-25",
    "mainPeriod": "p2019"
  },
  {
    "name": "Nicolas Wack",
    "commits": 6,
    "additions": 121,
    "deletions": 7,
    "first": "2015-10-05",
    "last": "2016-05-06",
    "mainPeriod": "p2015"
  },
  {
    "name": "Qi Xing",
    "commits": 4,
    "additions": 41,
    "deletions": 23,
    "first": "2018-08-13",
    "last": "2018-09-16",
    "mainPeriod": "p2016"
  },
  {
    "name": "Wei Yang",
    "commits": 4,
    "additions": 24,
    "deletions": 25,
    "first": "2018-05-30",
    "last": "2018-08-09",
    "mainPeriod": "p2016"
  },
  {
    "name": "crazybits",
    "commits": 4,
    "additions": 33,
    "deletions": 13,
    "first": "2017-12-08",
    "last": "2020-04-29",
    "mainPeriod": "p2016"
  },
  {
    "name": "Anton Autushka",
    "commits": 4,
    "additions": 6,
    "deletions": 20,
    "first": "2018-02-02",
    "last": "2018-02-08",
    "mainPeriod": "p2016"
  },
  {
    "name": "Zapata",
    "commits": 4,
    "additions": 5,
    "deletions": 5,
    "first": "2018-04-10",
    "last": "2018-06-19",
    "mainPeriod": "p2016"
  },
  {
    "name": "Chronos",
    "commits": 4,
    "additions": 7,
    "deletions": 1,
    "first": "2015-06-20",
    "last": "2015-06-27",
    "mainPeriod": "p2015"
  },
  {
    "name": "btcinshares",
    "commits": 3,
    "additions": 84,
    "deletions": 4,
    "first": "2017-11-22",
    "last": "2017-11-27",
    "mainPeriod": "p2016"
  },
  {
    "name": "Anzhy Cherrnyavski",
    "commits": 3,
    "additions": 61,
    "deletions": 13,
    "first": "2019-02-25",
    "last": "2019-02-28",
    "mainPeriod": "p2019"
  },
  {
    "name": "Tiago Peralta",
    "commits": 3,
    "additions": 10,
    "deletions": 5,
    "first": "2019-06-23",
    "last": "2019-06-24",
    "mainPeriod": "p2019"
  },
  {
    "name": "Tengfei Niu",
    "commits": 3,
    "additions": 2,
    "deletions": 3,
    "first": "2019-12-23",
    "last": "2019-12-25",
    "mainPeriod": "p2019"
  },
  {
    "name": "xiao93",
    "commits": 3,
    "additions": 3,
    "deletions": 1,
    "first": "2020-11-23",
    "last": "2021-11-06",
    "mainPeriod": "p2021"
  },
  {
    "name": "necklace",
    "commits": 2,
    "additions": 10,
    "deletions": 295,
    "first": "2018-06-19",
    "last": "2018-06-19",
    "mainPeriod": "p2016"
  },
  {
    "name": "pi314x",
    "commits": 2,
    "additions": 152,
    "deletions": 0,
    "first": "2026-09-06",
    "last": "2026-09-15",
    "mainPeriod": "p2024"
  },
  {
    "name": "ddylko",
    "commits": 2,
    "additions": 97,
    "deletions": 14,
    "first": "2019-07-24",
    "last": "2019-07-25",
    "mainPeriod": "p2019"
  },
  {
    "name": "nullcoset",
    "commits": 2,
    "additions": 31,
    "deletions": 22,
    "first": "2025-08-04",
    "last": "2025-08-04",
    "mainPeriod": "p2024"
  },
  {
    "name": "Scott Howard",
    "commits": 2,
    "additions": 30,
    "deletions": 0,
    "first": "2015-10-30",
    "last": "2015-10-30",
    "mainPeriod": "p2015"
  },
  {
    "name": "William",
    "commits": 2,
    "additions": 13,
    "deletions": 1,
    "first": "2018-03-23",
    "last": "2018-03-27",
    "mainPeriod": "p2016"
  },
  {
    "name": "d.yakovitsky",
    "commits": 2,
    "additions": 10,
    "deletions": 2,
    "first": "2018-08-23",
    "last": "2018-08-23",
    "mainPeriod": "p2016"
  },
  {
    "name": "iHashFury",
    "commits": 2,
    "additions": 3,
    "deletions": 4,
    "first": "2016-05-04",
    "last": "2016-10-10",
    "mainPeriod": "p2016"
  },
  {
    "name": "xuquan316",
    "commits": 2,
    "additions": 4,
    "deletions": 2,
    "first": "2018-12-28",
    "last": "2019-01-02",
    "mainPeriod": "p2016"
  },
  {
    "name": "SahkanDesertHawk",
    "commits": 2,
    "additions": 3,
    "deletions": 2,
    "first": "2017-05-22",
    "last": "2018-10-26",
    "mainPeriod": "p2016"
  },
  {
    "name": "Tydus",
    "commits": 2,
    "additions": 4,
    "deletions": 1,
    "first": "2018-07-04",
    "last": "2018-07-04",
    "mainPeriod": "p2016"
  },
  {
    "name": "Karl Semich",
    "commits": 2,
    "additions": 2,
    "deletions": 1,
    "first": "2019-04-21",
    "last": "2020-07-23",
    "mainPeriod": "p2019"
  },
  {
    "name": "bangzi1001",
    "commits": 2,
    "additions": 1,
    "deletions": 1,
    "first": "2018-07-09",
    "last": "2020-11-18",
    "mainPeriod": "p2016"
  },
  {
    "name": "Blockchain Projects BV",
    "commits": 1,
    "additions": 161,
    "deletions": 3,
    "first": "2017-12-18",
    "last": "2017-12-18",
    "mainPeriod": "p2016"
  },
  {
    "name": "Bartek Wrona",
    "commits": 1,
    "additions": 65,
    "deletions": 22,
    "first": "2017-08-28",
    "last": "2017-08-28",
    "mainPeriod": "p2016"
  },
  {
    "name": "Jose Marcial Vieira Bisneto",
    "commits": 1,
    "additions": 33,
    "deletions": 5,
    "first": "2018-02-11",
    "last": "2018-02-11",
    "mainPeriod": "p2016"
  },
  {
    "name": "litepresence",
    "commits": 1,
    "additions": 12,
    "deletions": 13,
    "first": "2022-12-04",
    "last": "2022-12-04",
    "mainPeriod": "p2021"
  },
  {
    "name": "sinetek",
    "commits": 1,
    "additions": 23,
    "deletions": 0,
    "first": "2021-01-08",
    "last": "2021-01-08",
    "mainPeriod": "p2021"
  },
  {
    "name": "alt",
    "commits": 1,
    "additions": 9,
    "deletions": 2,
    "first": "2017-04-15",
    "last": "2017-04-15",
    "mainPeriod": "p2016"
  },
  {
    "name": "Thomas Freedman",
    "commits": 1,
    "additions": 4,
    "deletions": 4,
    "first": "2017-03-17",
    "last": "2017-03-17",
    "mainPeriod": "p2016"
  },
  {
    "name": "Massimo Paladin",
    "commits": 1,
    "additions": 0,
    "deletions": 5,
    "first": "2023-03-24",
    "last": "2023-03-24",
    "mainPeriod": "p2021"
  },
  {
    "name": "VoR0220",
    "commits": 1,
    "additions": 5,
    "deletions": 0,
    "first": "2015-06-15",
    "last": "2015-06-15",
    "mainPeriod": "p2015"
  },
  {
    "name": "Adwitiya Mourya",
    "commits": 1,
    "additions": 2,
    "deletions": 2,
    "first": "2024-01-24",
    "last": "2024-01-24",
    "mainPeriod": "p2024"
  },
  {
    "name": "BhuzOr",
    "commits": 1,
    "additions": 2,
    "deletions": 2,
    "first": "2016-03-26",
    "last": "2016-03-26",
    "mainPeriod": "p2016"
  },
  {
    "name": "Roelandp",
    "commits": 1,
    "additions": 2,
    "deletions": 1,
    "first": "2016-10-10",
    "last": "2016-10-10",
    "mainPeriod": "p2016"
  },
  {
    "name": "lafona",
    "commits": 1,
    "additions": 2,
    "deletions": 1,
    "first": "2017-02-28",
    "last": "2017-02-28",
    "mainPeriod": "p2016"
  },
  {
    "name": "Bruce Steedman",
    "commits": 1,
    "additions": 1,
    "deletions": 1,
    "first": "2015-08-28",
    "last": "2015-08-28",
    "mainPeriod": "p2015"
  },
  {
    "name": "Charles Cooper",
    "commits": 1,
    "additions": 1,
    "deletions": 1,
    "first": "2017-05-05",
    "last": "2017-05-05",
    "mainPeriod": "p2016"
  },
  {
    "name": "Erkan Yilmaz",
    "commits": 1,
    "additions": 1,
    "deletions": 1,
    "first": "2016-11-11",
    "last": "2016-11-11",
    "mainPeriod": "p2016"
  },
  {
    "name": "Haruka Ma",
    "commits": 1,
    "additions": 1,
    "deletions": 1,
    "first": "2018-10-30",
    "last": "2018-10-30",
    "mainPeriod": "p2016"
  },
  {
    "name": "Jaewoo Cho",
    "commits": 1,
    "additions": 2,
    "deletions": 0,
    "first": "2015-07-20",
    "last": "2015-07-20",
    "mainPeriod": "p2015"
  },
  {
    "name": "Jozef Knaperek",
    "commits": 1,
    "additions": 1,
    "deletions": 1,
    "first": "2017-11-18",
    "last": "2017-11-18",
    "mainPeriod": "p2016"
  },
  {
    "name": "Krzysztof Szumny",
    "commits": 1,
    "additions": 2,
    "deletions": 0,
    "first": "2016-03-06",
    "last": "2016-03-06",
    "mainPeriod": "p2016"
  },
  {
    "name": "Paul Brossier",
    "commits": 1,
    "additions": 1,
    "deletions": 1,
    "first": "2017-11-12",
    "last": "2017-11-12",
    "mainPeriod": "p2016"
  },
  {
    "name": "Semen Martynov",
    "commits": 1,
    "additions": 1,
    "deletions": 1,
    "first": "2021-01-08",
    "last": "2021-01-08",
    "mainPeriod": "p2021"
  },
  {
    "name": "Troglodactyl",
    "commits": 1,
    "additions": 1,
    "deletions": 1,
    "first": "2015-06-10",
    "last": "2015-06-10",
    "mainPeriod": "p2015"
  },
  {
    "name": "bitcube",
    "commits": 1,
    "additions": 1,
    "deletions": 1,
    "first": "2016-01-05",
    "last": "2016-01-05",
    "mainPeriod": "p2016"
  },
  {
    "name": "lososeg",
    "commits": 1,
    "additions": 1,
    "deletions": 1,
    "first": "2018-07-05",
    "last": "2018-07-05",
    "mainPeriod": "p2016"
  },
  {
    "name": "TechnoL0g",
    "commits": 1,
    "additions": 1,
    "deletions": 0,
    "first": "2021-05-04",
    "last": "2021-05-04",
    "mainPeriod": "p2021"
  },
  {
    "name": "hammadsherwani",
    "commits": 1,
    "additions": 1,
    "deletions": 0,
    "first": "2021-04-24",
    "last": "2021-04-24",
    "mainPeriod": "p2021"
  },
  {
    "name": "liondani",
    "commits": 1,
    "additions": 1,
    "deletions": 0,
    "first": "2018-09-27",
    "last": "2018-09-27",
    "mainPeriod": "p2016"
  }
]

export const CONTRIBUTOR_PERIODS: ContributorPeriod[] = [
  {
    "commits": 1013,
    "additions": 161194,
    "deletions": 42845,
    "contributors": 18,
    "topByCommits": [
      {
        "name": "theoreticalbts",
        "commits": 355,
        "additions": 21634,
        "deletions": 16556
      },
      {
        "name": "Daniel Larimer",
        "commits": 312,
        "additions": 21980,
        "deletions": 14414
      },
      {
        "name": "Nathan Hourt",
        "commits": 145,
        "additions": 105950,
        "deletions": 5117
      },
      {
        "name": "Eric Frias",
        "commits": 84,
        "additions": 6816,
        "deletions": 1207
      },
      {
        "name": "Vikram Rajkumar",
        "commits": 83,
        "additions": 4310,
        "deletions": 5440
      }
    ],
    "topByLines": [
      {
        "name": "Nathan Hourt",
        "commits": 145,
        "additions": 105950,
        "deletions": 5117
      },
      {
        "name": "theoreticalbts",
        "commits": 355,
        "additions": 21634,
        "deletions": 16556
      },
      {
        "name": "Daniel Larimer",
        "commits": 312,
        "additions": 21980,
        "deletions": 14414
      }
    ],
    "id": "p2015",
    "label": "2015 and earlier",
    "from": "2015-06-08",
    "to": "2015-12-18"
  },
  {
    "commits": 1767,
    "additions": 86728,
    "deletions": 51411,
    "contributors": 56,
    "topByCommits": [
      {
        "name": "abitmore",
        "commits": 418,
        "additions": 18912,
        "deletions": 5078
      },
      {
        "name": "Alfredo Garcia",
        "commits": 378,
        "additions": 28893,
        "deletions": 5046
      },
      {
        "name": "Peter Conrad",
        "commits": 203,
        "additions": 5781,
        "deletions": 22047
      },
      {
        "name": "John M. Jones",
        "commits": 195,
        "additions": 11223,
        "deletions": 6457
      },
      {
        "name": "theoreticalbts",
        "commits": 84,
        "additions": 5223,
        "deletions": 1524
      }
    ],
    "topByLines": [
      {
        "name": "Alfredo Garcia",
        "commits": 378,
        "additions": 28893,
        "deletions": 5046
      },
      {
        "name": "Peter Conrad",
        "commits": 203,
        "additions": 5781,
        "deletions": 22047
      },
      {
        "name": "abitmore",
        "commits": 418,
        "additions": 18912,
        "deletions": 5078
      }
    ],
    "id": "p2016",
    "label": "2016–2018",
    "from": "2016-01-04",
    "to": "2018-12-31"
  },
  {
    "commits": 1271,
    "additions": 74278,
    "deletions": 31545,
    "contributors": 27,
    "topByCommits": [
      {
        "name": "abitmore",
        "commits": 376,
        "additions": 20373,
        "deletions": 5728
      },
      {
        "name": "John M. Jones",
        "commits": 238,
        "additions": 12708,
        "deletions": 11120
      },
      {
        "name": "Alfredo Garcia",
        "commits": 184,
        "additions": 6449,
        "deletions": 4129
      },
      {
        "name": "Peter Conrad",
        "commits": 170,
        "additions": 5890,
        "deletions": 2967
      },
      {
        "name": "Nathan Hourt",
        "commits": 92,
        "additions": 7602,
        "deletions": 4067
      }
    ],
    "topByLines": [
      {
        "name": "abitmore",
        "commits": 376,
        "additions": 20373,
        "deletions": 5728
      },
      {
        "name": "John M. Jones",
        "commits": 238,
        "additions": 12708,
        "deletions": 11120
      },
      {
        "name": "Michel Santos",
        "commits": 80,
        "additions": 13312,
        "deletions": 637
      }
    ],
    "id": "p2019",
    "label": "2019–2020",
    "from": "2019-01-01",
    "to": "2020-12-29"
  },
  {
    "commits": 907,
    "additions": 51083,
    "deletions": 20501,
    "contributors": 9,
    "topByCommits": [
      {
        "name": "abitmore",
        "commits": 893,
        "additions": 50990,
        "deletions": 20444
      },
      {
        "name": "ioBanker",
        "commits": 6,
        "additions": 53,
        "deletions": 37
      },
      {
        "name": "xiao93",
        "commits": 2,
        "additions": 2,
        "deletions": 1
      },
      {
        "name": "litepresence",
        "commits": 1,
        "additions": 12,
        "deletions": 13
      },
      {
        "name": "sinetek",
        "commits": 1,
        "additions": 23,
        "deletions": 0
      }
    ],
    "topByLines": [
      {
        "name": "abitmore",
        "commits": 893,
        "additions": 50990,
        "deletions": 20444
      },
      {
        "name": "ioBanker",
        "commits": 6,
        "additions": 53,
        "deletions": 37
      },
      {
        "name": "litepresence",
        "commits": 1,
        "additions": 12,
        "deletions": 13
      }
    ],
    "id": "p2021",
    "label": "2021–2023",
    "from": "2021-01-03",
    "to": "2023-12-14"
  },
  {
    "commits": 51,
    "additions": 715,
    "deletions": 333,
    "contributors": 4,
    "topByCommits": [
      {
        "name": "abitmore",
        "commits": 46,
        "additions": 530,
        "deletions": 309
      },
      {
        "name": "pi314x",
        "commits": 2,
        "additions": 152,
        "deletions": 0
      },
      {
        "name": "nullcoset",
        "commits": 2,
        "additions": 31,
        "deletions": 22
      },
      {
        "name": "Adwitiya Mourya",
        "commits": 1,
        "additions": 2,
        "deletions": 2
      }
    ],
    "topByLines": [
      {
        "name": "abitmore",
        "commits": 46,
        "additions": 530,
        "deletions": 309
      },
      {
        "name": "pi314x",
        "commits": 2,
        "additions": 152,
        "deletions": 0
      },
      {
        "name": "nullcoset",
        "commits": 2,
        "additions": 31,
        "deletions": 22
      }
    ],
    "id": "p2024",
    "label": "2024–2026",
    "from": "2024-01-24",
    "to": "2026-10-23"
  }
]

export const CONTRIBUTOR_YEARS: ContributorYear[] = [
  {
    "year": 2015,
    "commits": 1013,
    "additions": 161194,
    "deletions": 42845,
    "contributors": 18,
    "leaders": [
      {
        "name": "theoreticalbts",
        "commits": 355,
        "additions": 21634,
        "deletions": 16556
      },
      {
        "name": "Daniel Larimer",
        "commits": 312,
        "additions": 21980,
        "deletions": 14414
      },
      {
        "name": "Nathan Hourt",
        "commits": 145,
        "additions": 105950,
        "deletions": 5117
      }
    ]
  },
  {
    "year": 2016,
    "commits": 190,
    "additions": 11642,
    "deletions": 7080,
    "contributors": 20,
    "leaders": [
      {
        "name": "theoreticalbts",
        "commits": 83,
        "additions": 5218,
        "deletions": 1522
      },
      {
        "name": "abitmore",
        "commits": 18,
        "additions": 65,
        "deletions": 32
      },
      {
        "name": "Daniel Larimer",
        "commits": 17,
        "additions": 143,
        "deletions": 126
      }
    ]
  },
  {
    "year": 2017,
    "commits": 315,
    "additions": 9886,
    "deletions": 5032,
    "contributors": 26,
    "leaders": [
      {
        "name": "Alfredo Garcia",
        "commits": 91,
        "additions": 2169,
        "deletions": 692
      },
      {
        "name": "Peter Conrad",
        "commits": 80,
        "additions": 2857,
        "deletions": 1914
      },
      {
        "name": "Vikram Rajkumar",
        "commits": 34,
        "additions": 786,
        "deletions": 937
      }
    ]
  },
  {
    "year": 2018,
    "commits": 1262,
    "additions": 65200,
    "deletions": 39299,
    "contributors": 28,
    "leaders": [
      {
        "name": "abitmore",
        "commits": 368,
        "additions": 17822,
        "deletions": 4654
      },
      {
        "name": "Alfredo Garcia",
        "commits": 287,
        "additions": 26724,
        "deletions": 4354
      },
      {
        "name": "John M. Jones",
        "commits": 195,
        "additions": 11223,
        "deletions": 6457
      }
    ]
  },
  {
    "year": 2019,
    "commits": 866,
    "additions": 47790,
    "deletions": 27181,
    "contributors": 22,
    "leaders": [
      {
        "name": "John M. Jones",
        "commits": 209,
        "additions": 11220,
        "deletions": 10231
      },
      {
        "name": "Peter Conrad",
        "commits": 170,
        "additions": 5890,
        "deletions": 2967
      },
      {
        "name": "Alfredo Garcia",
        "commits": 166,
        "additions": 6199,
        "deletions": 3975
      }
    ]
  },
  {
    "year": 2020,
    "commits": 405,
    "additions": 26488,
    "deletions": 4364,
    "contributors": 10,
    "leaders": [
      {
        "name": "abitmore",
        "commits": 285,
        "additions": 17037,
        "deletions": 2625
      },
      {
        "name": "Michel Santos",
        "commits": 39,
        "additions": 6713,
        "deletions": 361
      },
      {
        "name": "John M. Jones",
        "commits": 29,
        "additions": 1488,
        "deletions": 889
      }
    ]
  },
  {
    "year": 2021,
    "commits": 496,
    "additions": 30863,
    "deletions": 9856,
    "contributors": 6,
    "leaders": [
      {
        "name": "abitmore",
        "commits": 490,
        "additions": 30835,
        "deletions": 9854
      },
      {
        "name": "xiao93",
        "commits": 2,
        "additions": 2,
        "deletions": 1
      },
      {
        "name": "sinetek",
        "commits": 1,
        "additions": 23,
        "deletions": 0
      }
    ]
  },
  {
    "year": 2022,
    "commits": 277,
    "additions": 11874,
    "deletions": 8473,
    "contributors": 3,
    "leaders": [
      {
        "name": "abitmore",
        "commits": 270,
        "additions": 11809,
        "deletions": 8423
      },
      {
        "name": "ioBanker",
        "commits": 6,
        "additions": 53,
        "deletions": 37
      },
      {
        "name": "litepresence",
        "commits": 1,
        "additions": 12,
        "deletions": 13
      }
    ]
  },
  {
    "year": 2023,
    "commits": 134,
    "additions": 8346,
    "deletions": 2172,
    "contributors": 2,
    "leaders": [
      {
        "name": "abitmore",
        "commits": 133,
        "additions": 8346,
        "deletions": 2167
      },
      {
        "name": "Massimo Paladin",
        "commits": 1,
        "additions": 0,
        "deletions": 5
      }
    ]
  },
  {
    "year": 2024,
    "commits": 6,
    "additions": 6,
    "deletions": 8,
    "contributors": 2,
    "leaders": [
      {
        "name": "abitmore",
        "commits": 5,
        "additions": 4,
        "deletions": 6
      },
      {
        "name": "Adwitiya Mourya",
        "commits": 1,
        "additions": 2,
        "deletions": 2
      }
    ]
  },
  {
    "year": 2025,
    "commits": 3,
    "additions": 32,
    "deletions": 23,
    "contributors": 2,
    "leaders": [
      {
        "name": "nullcoset",
        "commits": 2,
        "additions": 31,
        "deletions": 22
      },
      {
        "name": "abitmore",
        "commits": 1,
        "additions": 1,
        "deletions": 1
      }
    ]
  },
  {
    "year": 2026,
    "commits": 42,
    "additions": 677,
    "deletions": 302,
    "contributors": 2,
    "leaders": [
      {
        "name": "abitmore",
        "commits": 40,
        "additions": 525,
        "deletions": 302
      },
      {
        "name": "pi314x",
        "commits": 2,
        "additions": 152,
        "deletions": 0
      }
    ]
  }
]

export function contributorLabel(name: string): string {
  const found = CONTRIBUTORS.find((row) => row.name === name)
  return found?.alias ? `${found.name} (${found.alias})` : name
}

export function changedLines(row: { additions: number; deletions: number }): number {
  return row.additions + row.deletions
}
