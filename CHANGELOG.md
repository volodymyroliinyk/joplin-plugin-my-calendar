# Changelog

All notable changes to this project will be documented in this file. See [standard-version](https://github.com/conventional-changelog/standard-version) for commit guidelines.

### [1.8.4](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.8.3...v1.8.4) (2027-01-01)


### ⚡ Performance Improvements

* paint only the visible days of long events ([de69651](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/de696512f531e3e1d7054cf9183869a4d4b31a1f))
* reread only changed notes after sync and imports ([c621654](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/c62165456ee5ccee569bb1022199c56999268ea8))
* reuse date formatters and parsed exclude dates ([4aad415](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/4aad4154897080579e9448ee225540129e7ecbb9))
* scan notes once per scheduled import cycle ([875e48d](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/875e48df1a6ce60e25b20c92754e83891a2b3c3d))
* send only displayed event fields to the panel ([b049b07](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/b049b07daec6d5e2fc3722b0167d06c98af9ca18))
* stop recalculating events on day click ([2d0d568](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/2d0d5683116d2c69ec1e2b63f37989dbac80cc87))


### 👾 Bug Fixes

* accept only real colors from event notes ([31733e1](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/31733e1a9ce787ccb9ede90cd397cf69c5bd2378))
* correct the Future group title ([c00b503](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/c00b50364fe02baff7289bf54d8879b634b55f72))
* distinguish today from the selected day ([0c860e2](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/0c860e20e0981f95043f21313a5bc9a707ab7fc8))
* escape Markdown in imported reminder links ([a3503e1](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/a3503e1a25fce51cdd020ad59df22175f7aa7f87))
* import events that use Windows timezone names ([71688e7](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/71688e71582afb30edb711465c60617db6339cd2))
* keep calendar working when one event has an invalid timezone ([c51cea4](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/c51cea46311f730eea69fdcc0a86a344a503fa14))
* keep existing reminders when the alarm setting cannot be read ([4bd00e6](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/4bd00e69862fab415b36349c944e1a5a5ff0b2ff))
* keep note edits made while an ICS import is running ([aaff08e](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/aaff08e95448bca0f044459e08a7871d2404bd04))
* keep private ICS links and reminder titles out of logs ([f249162](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/f249162ffc10afe7deaaabc102f8e207b6ad28f2))
* keep the calendar height the same in every month ([86f91c8](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/86f91c85630d91301d51ba2a01050dec411946d3))
* keep the chosen event color when settings are refreshed ([f454f54](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/f454f54fdd4e927cd4f144926de4366a4cf286ab))
* let the last scheduled calendar own shared events ([e4aafbc](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/e4aafbc31e83a3d703545939c97a5b00669d7653))
* limit the size of ICS imports ([6a6535b](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/6a6535b2b53b6c1324293d05f42728843f3c0e4a))
* make the calendar usable with the keyboard ([4f489fd](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/4f489fd6e41d9e34e2889add5f282c6e28c3f714))
* make the date picker icon visible in dark themes ([ff4c643](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/ff4c64365cfc5ab40df69325a6589b2a4c969653))
* never leave scheduled ICS import stuck on a broken download ([0e9f9bd](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/0e9f9bddb8dbea32791e1f74190ca5f67270efc3))
* prevent oversized event data from freezing the plugin ([8f5384f](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/8f5384f655a8ef985453797ea02d77d42da8e9c4))
* process each backend message once in the calendar panel ([5fa5c7c](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/5fa5c7c895a38e428d9d838d491eabd96295ca6a))
* rebuild events cache when it is invalidated mid-rebuild ([f887582](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/f88758200d205694ef4215a8abb59ca515285937))
* run ICS imports one at a time to avoid duplicate notes ([1e4bf13](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/1e4bf13a9cf144b2363415deae4a9fba0abc06c1))
* select a day of the month being shown ([c1496da](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/c1496da3ec891e1a5a5c33e6a84fb3a2ad954844))
* show All day for events that fill the whole day ([3d99079](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/3d990795473d08e9f37e5c0684c389b08bf13ecd))
* show event times in the local timezone in the day list ([4eff46b](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/4eff46b301820f3efa9e80614923a684ac1550ac))
* show only the repeat fields that apply ([8f064ad](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/8f064ad974f7bace372545604eb10c56d7ce0b52))
* show repeating events with a UTC offset at the right time ([ed190ba](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/ed190ba8554e9b51ec77a67a1b17c46967f3ceef))
* skip repeat days before the event start ([c644691](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/c6446914c18a28b3cb8a45b397b3347c3103eec0))
* stop event descriptions from overriding event fields ([f546093](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/f54609337b88b48cc162d02d87b25c1e571105d2))
* stop moving events shared by several scheduled calendars ([16cdd7b](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/16cdd7b2dcba598606016f264ec058a41230f8d6))
* suggest a one-hour event at the next quarter hour ([0e6bab2](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/0e6bab27acdc65857177eca27406fada6ddb7757))
* update the calendar after sync ([dbddc1d](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/dbddc1ddb896437aa172c5ed3f9c30859cfe63ac))
* use a clearer label for the calendar refresh button ([9a30966](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/9a309669f7b983eabc6d283f2d0fe6741352cbf3))
* use the selected day in the event form ([4132994](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/4132994cd8db063aa9d4fbcfe92caa339d00f7f8))

### [1.8.3](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.8.2...v1.8.3) (2026-12-03)


### 👾 Bug Fixes

* changelog ([005c2a3](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/005c2a37574a0c5eb693f074b4ea1aa396094771))
* show ICS import progress and group completed tasks in Done ([b8bd4aa](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/b8bd4aabb949df49dce1009e4965fc71c1190e3d))

## [1.8.2](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.8.1...v1.8.2) (2026-09-11)


### 👾 Bug Fixes

* correct week numbering across DST ([9267996](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/92679964cafd449e4601d3ddccebb5ba4aa832ee))
* **release:** include package lock in version bump ([c367009](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/c3670093e02c681678bc20d1e11a9b58e12a0047))

## [1.8.1](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.8.0...v1.8.1) (2026-08-12)


### 👾 Bug Fixes

* collapsible section styles ([a2f21bd](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/a2f21bdc4908a6e0e6b659745c57241419982fef))


### ✨ Features

* make ICS import collapsible and collapsed by default ([cc12187](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/cc12187c929934582b1e187ea475fcb2c3217b18))

## [1.8.0](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.7.2...v1.8.0) (2026-07-24)


### ✨ Features

* add in-panel event creation form ([651a4f6](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/651a4f6fd9ae7556e555a4e1d0621b5ca53e5c9d))
* add manual scheduled ICS import button ([f3afefb](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/f3afefb9e1daab8e1c935780a59fcdb9869b30dc))
* dim completed todo events and show checked icon ([a57dd03](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/a57dd03f4c3bd0d5d1499f05193465a350afc0cc))
* improve add event validation and UX ([b762bff](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/b762bff96ceef7646c43f15a53b0b56eb2c8cfde))
* individual colors for lighg and dark modes ([e49075d](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/e49075d0b81abc0673d729ac5543612681381943))


### 👾 Bug Fixes

* apply cancelled recurrence exceptions to existing masters ([cf6626e](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/cf6626ef7637ec42a2c0527d693a208afaa2f9b4))
* automate Joplin restart and DevTools opening ([3a3601c](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/3a3601c7b8e632843168a70b3a20b02a9f15d4a6))
* automate Joplin restart and DevTools opening 2 ([3fa92ab](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/3fa92ab06a23290ee2e1d42ba5b23983a2672195))
* bound and index alarm reconciliation ([2c55e3f](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/2c55e3fa1b7b6d46a729ab38cfba79858453e70a))
* cap recurrence expansion for large ranges ([aee0424](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/aee0424bfce8639fc1acf44dd3c9da53af32b7ce))
* clear range cache after calendar data changes ([e7093bb](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/e7093bb4c912c50dc8af1bbd8719bd82a13bfe0f))
* commit ICS import state only after successful writes ([de9246c](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/de9246cc14d1d036259bd9b709457a903f3a668a))
* dedupe imported events across notebooks ([f8ce782](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/f8ce782b0d098bd1cb6b1b9ec46a496e7d89f41a))
* dedupe imported events across notebooks ([813a0a9](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/813a0a9c0c2fa1528bb731fe48343fbcadb0d70a))
* deduplicate event keys before concurrent import ([8fce9be](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/8fce9be373a7a3f45fd721f993b1dcc9810291e1))
* delete imported alarms when ICS alarms are disabled ([28e5c71](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/28e5c717ec163b58ae40b268e580284d4cd7cf11))
* finalize scheduled import cache invalidation ([9532e0d](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/9532e0d51d0889c24a68520c2b06b25fdb26cfbb))
* make release workflow resumable and authentication-aware ([c0169d0](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/c0169d0d9f237ab52e52b5a62a46881dbd450aa6))
* normalize all-day event semantics ([80fb46c](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/80fb46c1bf143f37777c2624b3c08fe1755fdcdb))
* preserve alarm creation after normalization failure ([0751f63](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/0751f630980d6fa98f9d599721a66254fa9f69e7))
* preserve ICS metadata after note parsing ([4a5c18e](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/4a5c18e3e5e6c694bb03b144dd35393b7c3fc5a9))
* prevent alarm cleanup from emptying Joplin trash ([b4a18ee](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/b4a18ee69d98f071209fe57adc47e117997307d8))
* prevent stale note refresh from overwriting cache ([8f8a701](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/8f8a7015a98838ab365f13c0ce24d43dc4da59eb))
* refine ICS import form styling and file picker ([277bcfd](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/277bcfd45f817b702d13ff7a0854b9a16df85d8c))
* reject normalized invalid calendar dates ([b602c49](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/b602c492f09d1bbd3bf419eed153a9b503407dfe))
* reject unsupported ICS timezone identifiers ([6681795](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/6681795afe439c0ef8a27af2b1d8a9098d26aa1d))
* report tag attachment failures as partial success ([10246f6](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/10246f64021431671663a5f6a1d27d4c216298c5))
* skip recurrence instances in DST gaps ([384020f](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/384020f07b85fd7080c870a0651f0dcc805821e5))
* stabilize events cache invalidation ([87777e9](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/87777e9f019ee7c9dee00344e7d5d88ee207b19f))
* surface duplicate event ownership warnings ([5e061b8](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/5e061b84b78cc9067641f1b8238db1421018135a))
* unify event form control padding ([3f96326](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/3f96326761c6e603e94a64af44e63886317cce83))
* unify event form control padding 2 ([0bf97ea](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/0bf97ea01edd6d5d9d68a6aff74bc744bbf5f535))
* unify event form control padding 3 ([212f08f](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/212f08f0079cba87d05e9f6775aeae8a57182f2f))
* use half-open boundaries for calendar ranges ([ebbaf3b](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/ebbaf3b633f9806e9a08bec54045ba58a38c1ce3))

### [1.7.2](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.7.1...v1.7.2) (2026-06-13)


### 👾 Bug Fixes

* preserve incomplete alarms during synchronization ([b7a4012](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/b7a40125c4de7b7fe95930350afd2e121eebb8b5))

### [1.7.1](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.7.0...v1.7.1) (2026-05-16)


### 👾 Bug Fixes

* canonicalize mycalendar event serialization for stable reimport ([cdc0b5b](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/cdc0b5b7451897877e08e2e1da309f77acda095e))
* canonicalize mycalendar event serialization for stable reimport ([79d4a6f](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/79d4a6f0f642da8804c9927832b525afc68958ef))
* center mc-count badge vertically on desktop ([090e3a2](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/090e3a2d27bdcdc2326bce134fd59a4ce9e14805))
* toggle calendar panel reliably on first action after restart ([4584996](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/45849967078d2ac90c718bd5f7ba0ff303b77368))

## [1.7.0](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.6.3...v1.7.0) (2026-04-12)


### ✨ Features

* add automated ICS import from URLs ([598156b](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/598156bf4ce7e3fb104892df1a73531b7cb739d8))
* add configurable timeline color and reminder emoji settings ([c9309e1](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/c9309e1d0dc55f350acae7c60bc09a5c7ba3ce64))
* make ICS reminder emoji configurable ([75a79eb](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/75a79eb19d5d5cf681587395476fbb7867f6a102))
* SETTING_IMPORT_DEFAULT_EVENT_COLOR for auto import and manual import ([6a1aa38](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/6a1aa38ecf2681d5a16e5bcaf366c0f938fd08b7))


### ⚡ Performance Improvements

* speed up ICS import by scoping note scans and parallelizing writes ([9789159](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/9789159fb2d5feb7ddd1469c0e3cb8e98a048fe0))


### 👾 Bug Fixes

* **cache:** guard incremental note refresh against cache invalidation race ([7c1cb68](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/7c1cb68e84ff16f8a900930ee93f04ce0a0210d9))
* **colors:** normalize all hex colors to lowercase across import and settings paths ([1140969](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/1140969df27cf07c2e1e43b7377d7e6438bf4915))
* handle date-only repeat_until values and disable ICS alarms fallback ([0bbf21e](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/0bbf21e636d95824a9c056bb17b8dc349ea28252))
* handle EXDATE and cancelled recurring ICS exceptions ([66a7f72](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/66a7f722f45fb4b247bffd810666493063a9c437))
* keep overlapping multi-day events in date click list ([6481302](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/648130280ea8920b479a09d40fe256d9a6c8ec4d))
* make ICS event ownership deterministic during import ([0ffe209](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/0ffe2098002c693fcb279a213876df643c8ce22c))
* normalize all imported and configured hex colors to lowercase ([dfa5e71](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/dfa5e71985a3663947fbf336cdfd7b468d8a8248))
* normalize imported colors and dedupe recurring weekdays ([219a976](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/219a976b327a9b1cb65fd1f766442612bca3253b))
* **parser:** preserve hex values in color field while keeping inline comment behavior for other fields ([2408a5d](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/2408a5d834a581577efe28a3d7329278c517635c))
* preserve local day range and timezone-aware occurrence expansion ([7e17f57](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/7e17f57825f946885fe7f91d35254d8dd55f23ca))
* remove legacy 4-pair cap for ICS settings ([f6ae1ec](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/f6ae1ec8a4b48f1f42b013caa06214ec771172fc))
* scope default import color override to scheduled ICS import ([7eac35b](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/7eac35ba9af3262a84163b40143c6ef2b387e743))
* scope default import color override to scheduled ICS import ([3ba1a22](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/3ba1a22254811f0040b9e8e8d9130f27c5afe571))
* **toast:** prevent deleted ghost messages from endlessly reappearing after navigation ([70a9b54](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/70a9b549c97d679db2dd397f76b72c971fdfb6ec))
* update .test-status in pre-pack workflow ([5ae2e8d](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/5ae2e8d95cb933132510ab3faba14704114f4cc2))

### [1.6.3](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.6.2...v1.6.3) (2026-03-21)

### [1.6.2](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.6.1...v1.6.2) (2026-03-17)


### 👾 Bug Fixes

* **ui:** handle DST day boundaries when slicing calendar events ([6d3bc3a](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/6d3bc3a1de3db4bb245a6fb33fd6fe68939d01bd))

### [1.6.1](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.6.0...v1.6.1) (2026-03-06)


### 👾 Bug Fixes

* harden Toggle My Calendar registration for menu toolbar and hotkey ([79e4221](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/79e42211ce70356174444d63d175c47c986c619f))

## [1.6.0](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.5.3...v1.6.0) (2026-02-19)


### ✨ Features

* add clear events cache toolbar button ([f16efab](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/f16efabbd5a45efb00c68879f5be34d61962f95c))
* **day-events:** add grouped mode with ongoing/feature/past and hide empty sections ([b07c2f4](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/b07c2f4cf5c714ff230bfcbb657897de74efc9b1))


### 👾 Bug Fixes

* handle missing panel focus on mobile and improve UI error logging ([a6e847d](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/a6e847dcb19030886d8f859604bf6ed38290d746))
* validate date ranges and improve env compatibility ([89989e0](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/89989e04dd9498ccdd6522e9ec8d9daa8f4bc754))

### [1.5.3](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.5.2...v1.5.3) (2026-02-10)


### 👾 Bug Fixes

* add per-note cache refresh for events ([8e0663f](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/8e0663f6fb8a716a0c14ebd2d30d80c3e026e044))
* fold ics lines to 75 chars ([efcae52](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/efcae52757a12a572adb8653c14a436960a3d3d5))
* persist todo flags during ics import ([80905e9](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/80905e950f4bde791221b5cd4a14ad45f3fe0aa1))
* preserve escaped hash in ics values ([ee5bdc6](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/ee5bdc67a93f8ade039d78df8dfcf64d8ae98010))
* restore ui log routing and unwrap panel messages ([5f71841](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/5f7184101d520bccdb3669a58b7ec5273f3d91ee))
* retain recent alarms and sync todo fields ([f7f55bf](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/f7f55bfbd59ba524e6f39497c07876dc7ecd8efa))
* support multiline descriptions and ignore empty fields ([21340ac](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/21340acfb71b3a1e52d7964766ae47a4fe16bfbc))

### [1.5.2](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.5.1...v1.5.2) (2026-02-07)

### [1.5.1](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.5.0...v1.5.1) (2026-02-07)


### 👾 Bug Fixes

* resolve race condition in Android WebView initialization ([93030fc](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/93030fc945dadcb0bc8521e922cb0873784d6977))

## [1.5.0](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.4.1...v1.5.0) (2026-02-06)


### ✨ Features

* add time format setting (12h/24h) ([6a11512](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/6a115128e97b1f81babcaea1df531c4327d32ed6))


### 👾 Bug Fixes

* prevent UI reload on panel focus ([1ee22db](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/1ee22db78c6425102e6607eaab0c69a0a027eaf2))

### [1.4.1](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.4.0...v1.4.1) (2026-02-05)


### 👾 Bug Fixes

* allow release script to commit to main branch ([4413e58](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/4413e5815e1a89e1a3ce538bcbfcb7fa2ebaee70))
* reduce timezone warning spam and fix weekly recurrence fallback ([ec38d68](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/ec38d685087fd1ef289f58402295309773f9324c))

## [1.4.0](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.3.1...v1.4.0) (2026-02-05)


### ✨ Features

* add alarm indicators to UI and fix timezone handling for recurring events ([de7f5ef](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/de7f5ef51cac2899b7b3b0b77eaff5c236888b84))
* implement week numbers with support for Monday/Sunday starts ([c0c0fb8](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/c0c0fb80a7bcf64887ce01701e86f1933de9ecf9))

### [1.3.1](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.3.0...v1.3.1) (2026-02-04)


### 👾 Bug Fixes

* eliminate UI flickering and improve mobile initialization ([01d378f](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/01d378f198a416777414c2c4d92627f9b903f58c))

## [1.3.0](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.2.7...v1.3.0) (2026-02-04)


### ✨ Features

* ui enhancements ([af04211](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/af04211e1efcb8816ebd3decec7da11a74048118))

### [1.2.7](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.2.6...v1.2.7) (2026-02-02)


### 👾 Bug Fixes

* ensure publish folder is included in npm package ([213f287](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/213f28721fbd041804e96351bb6b2dbf8d04e28c))

### [1.2.6](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.2.5...v1.2.6) (2026-02-02)

### [1.2.5](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.2.4...v1.2.5) (2026-02-01)

### [1.2.4](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.2.3...v1.2.4) (2026-02-01)

### [1.2.3](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.2.2...v1.2.3) (2026-02-01)

### 1.2.2 (2026-02-01)


### 👾 Bug Fixes

* add authentication checks and redundant build step to release script ([4c59a6d](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/4c59a6d681b75b825b73b2bc20f185ca30534a5c))
* update pack script and remove deprecated husky config ([6a2ba19](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/6a2ba19a6b11beb302be0cd0f92717e7e3294dca))
* use static label for toggle command to avoid UI sync issues ([e2d4c99](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/e2d4c99aa880a2d7b837b1cf044bfbaf3678efaa))


### ✨ Features

* add option to empty trash after alarm cleanup ([80ed82b](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/80ed82b8102ee73d5b14341d9531849953d40700))
* add setting to toggle event timeline visibility ([263013c](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/263013c05404b96f5d3ab8eaa0ef61aaa322c26d))
* add setting to toggle ICS alarm import ([7cb16f2](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/7cb16f276f43882136ce432464875ae154605d56))
* enhance alarm notification content ([f12cd29](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/f12cd2967900d54ca742d04101cc8545cc2af709))
* improve github release notes extraction ([94d6173](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/94d6173ad08a826cebd71edbfe00ff26b0c140e0))
* optimize alarm synchronization logic ([46a1bc8](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/46a1bc87573e8f9ea51dffe2e1281946e4873c69))

### 1.2.1 (2026-02-01)


### 👾 Bug Fixes

* add authentication checks and redundant build step to release script ([4c59a6d](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/4c59a6d681b75b825b73b2bc20f185ca30534a5c))
* update pack script and remove deprecated husky config ([6a2ba19](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/6a2ba19a6b11beb302be0cd0f92717e7e3294dca))
* use static label for toggle command to avoid UI sync issues ([e2d4c99](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/e2d4c99aa880a2d7b837b1cf044bfbaf3678efaa))


### ✨ Features

* add option to empty trash after alarm cleanup ([80ed82b](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/80ed82b8102ee73d5b14341d9531849953d40700))
* add setting to toggle event timeline visibility ([263013c](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/263013c05404b96f5d3ab8eaa0ef61aaa322c26d))
* add setting to toggle ICS alarm import ([7cb16f2](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/7cb16f276f43882136ce432464875ae154605d56))
* enhance alarm notification content ([f12cd29](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/f12cd2967900d54ca742d04101cc8545cc2af709))
* improve github release notes extraction ([94d6173](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/94d6173ad08a826cebd71edbfe00ff26b0c140e0))
* optimize alarm synchronization logic ([46a1bc8](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/46a1bc87573e8f9ea51dffe2e1281946e4873c69))

## 1.2.0 (2026-02-01)


### 👾 Bug Fixes

* add authentication checks and redundant build step to release script ([4c59a6d](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/4c59a6d681b75b825b73b2bc20f185ca30534a5c))
* update pack script and remove deprecated husky config ([6a2ba19](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/6a2ba19a6b11beb302be0cd0f92717e7e3294dca))
* use static label for toggle command to avoid UI sync issues ([e2d4c99](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/e2d4c99aa880a2d7b837b1cf044bfbaf3678efaa))


### ✨ Features

* add option to empty trash after alarm cleanup ([80ed82b](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/80ed82b8102ee73d5b14341d9531849953d40700))
* add setting to toggle event timeline visibility ([263013c](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/263013c05404b96f5d3ab8eaa0ef61aaa322c26d))
* add setting to toggle ICS alarm import ([7cb16f2](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/7cb16f276f43882136ce432464875ae154605d56))
* enhance alarm notification content ([f12cd29](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/f12cd2967900d54ca742d04101cc8545cc2af709))
* improve github release notes extraction ([94d6173](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/94d6173ad08a826cebd71edbfe00ff26b0c140e0))
* optimize alarm synchronization logic ([46a1bc8](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/46a1bc87573e8f9ea51dffe2e1281946e4873c69))

## 1.1.0 (2026-02-01)


### 👾 Bug Fixes

* add authentication checks and redundant build step to release script ([4c59a6d](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/4c59a6d681b75b825b73b2bc20f185ca30534a5c))
* update pack script and remove deprecated husky config ([6a2ba19](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/6a2ba19a6b11beb302be0cd0f92717e7e3294dca))
* use static label for toggle command to avoid UI sync issues ([e2d4c99](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/e2d4c99aa880a2d7b837b1cf044bfbaf3678efaa))


### ✨ Features

* add option to empty trash after alarm cleanup ([80ed82b](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/80ed82b8102ee73d5b14341d9531849953d40700))
* add setting to toggle event timeline visibility ([263013c](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/263013c05404b96f5d3ab8eaa0ef61aaa322c26d))
* add setting to toggle ICS alarm import ([7cb16f2](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/7cb16f276f43882136ce432464875ae154605d56))
* enhance alarm notification content ([f12cd29](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/f12cd2967900d54ca742d04101cc8545cc2af709))
* improve github release notes extraction ([94d6173](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/94d6173ad08a826cebd71edbfe00ff26b0c140e0))
* optimize alarm synchronization logic ([46a1bc8](https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/commit/46a1bc87573e8f9ea51dffe2e1281946e4873c69))

## [1.0.0] - 2025-01-25

### Added

- **Initial release of My Calendar for Joplin.**
- **Calendar View**: Interactive monthly grid and detailed day view.
- **Notes as Events**: Markdown-based event definition block (` ```mycalendar-event `).
- **ICS Import System**: Support for importing standard calendar files with deduplication.
- **Automated Alarms**: Automatic conversion of ICS `VALARM` to native Joplin Todo notes with reminders.
- **Recurrence Support**: Full support for Daily, Weekly, Monthly, and Yearly recurring events.
- **Timezone Support**: Native handling of IANA timezones and UTC offsets.
- **Security**: Built-in sanitization to protect against XSS in events.
- **Customization**: Settings for week start day, alarm scan range, and more.

[Unreleased]: https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/compare/v1.0.0...HEAD

[1.0.0]: https://github.com/volodymyroliinyk/joplin-plugin-my-calendar/releases/tag/v1.0.0
