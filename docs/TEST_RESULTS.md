# Test results

## යැපුම් ආරක්ෂක යාවත්කාලීනය — 2026-12-31

`arena/1a14715c-sebro2011-cosmora` ශාඛාවේ ධාවනයයි. පෙර තිබූ `ws` high උපදෙස් 1ක් සහ
moderate 5ක් යැපුම් යාවත්කාලීනයෙන් පසු 0 vulnerabilities විය. ගණන් සහ හැෂ්
`docs/test-results.json` හි සටහන් කර ඇත (0 fail).

| පරීක්ෂාව | ප්‍රතිඵලය |
| --- | --- |
| `npm test` | පරීක්ෂණ ගොනු 151ක්, පරීක්ෂණ 1629ක්. මුල් ධාවනයේ අසමත් වූයේ මෙම වාර්තාවේ පැරණි හැෂ් පරීක්ෂාව පමණි; වාර්තාව යාවත්කාලීන කළ පසු `npm run test:test-results` 5/5 සමත් විය. ඒ අනුව අවසාන ප්‍රතිඵලය 0 fail වේ. |
| `npm audit` | 0 vulnerabilities (පෙර: `ws` high 1ක් + moderate 5ක්). |
| `npm ci` | ලොක්ෆයිලයෙන් පැකේජ 850ක් ස්ථාපනය විය; `ERESOLVE` නැත. |
| `npm run lint` | සමත් (`tsc --noEmit` + ESLint). |
| `npm run build` | සමත්. PWA `generateSW` (glob 15 මාර්ගය) precache 160ක්, 4.27 MiB; bundle budgets සමත්. |
| `npm run test:security-headers` / `test:hygiene` / `test:process-guards` / `test:rate-limit` | 14 / 10 / 8 / 9 සමත්. |
| COSMORA_AI_v3 | GitHub CI හි Python පරීක්ෂණ 107 සමත්. |
| Browser E2E | සැබෑ උපාංගයක දෘශ්‍ය පරීක්ෂාව සිදු කර නැත — NOT MEASURED. |

`ws` 8.23.0 → 8.23.4 (CVSS 7.5 DoS උපදෙස් හතරක්), `glob` override 14.0.6 → 15.0.20,
`minimatch` override 11.0.8 → 11.0.31. CI හි යැපුම් දොරටුව `--audit-level=high` සිට
`--audit-level=moderate` දක්වා තද කර ඇත.

---

## Historical run — 2026-12-30

## CSS budget සහ CI වාර්තා යාවත්කාලීන කිරීම — 2026-12-30

`fix/eager-css-budget` ශාඛාවේ GitHub [Verify run](https://github.com/sebro2011/sebro2011-Cosmora/actions/runs/52798630278) හි ප්‍රතිඵලය `docs/test-results.json` හි සටහන් කර ඇත.

| පරීක්ෂාව | ප්‍රතිඵලය |
| --- | --- |
| `npm test` | පරීක්ෂණ ගොනු 151ක්, පරීක්ෂණ 1629ක්. මුල් ධාවනයේ 1627 සමත්, 2 fail. අසමත් වූයේ මෙම වාර්තාවේ පරණ ගොනු ගණන සහ හැෂ් පරීක්ෂණ දෙක පමණි. වාර්තාව නිවැරදි කළ පසු `npm run test:test-results` 5/5 සමත් විය; ඒ අනුව අවසාන ප්‍රතිඵලය 0 fail වේ. |
| Phase 8D | 5/5 සමත්. `index.css` 221.8 KiB සිට 212.6 KiB දක්වා අඩු විය; සීමාව 220 KiB ලෙසම පවතී. |
| News | 17/17 සමත්; News route එකට අවශ්‍ය ticker සහ controls CSS එය විවෘත කරන විට පූරණය වේ. |
| Production build (local) | සමත්. PWA සහ bundle budgets සමත්. |
| COSMORA_AI_v3 | GitHub CI හි Python පරීක්ෂණ 107 සමත්. |
| Browser E2E | සැබෑ උපාංගයක දෘශ්‍ය පරීක්ෂාව සිදු කර නැත. |

වාර්තාවේ ගණන් සහ හැෂ් යාවත්කාලීන කර වාර්තා පරීක්ෂණ නැවත ධාවනය කර ඇත. සම්පූර්ණ CI නැවත ධාවනයේ ප්‍රතිඵල GitHub PR #142 හි ඇත.

---

## Historical run — 2026-12-29

## Liquid Glass Studio preset එක වෙබ් අඩවියට අනුගත කිරීම — 2026-12-29

`arena/990ccee0-sebro2011-cosmora` ශාඛාවේ පරීක්ෂණයි. අදාළ කේතයට සහ පරීක්ෂණවලට
ගැලපෙන හැෂ් අගයන් `docs/test-results.json` හි ඇත (0 fail).

පරිශීලකයා දුන් Liquid Glass Studio JSON preset එක (`refFactor 3.76`,
`refThickness 19.47`, `refDispersion 10.8`, `glareFactor 90`) ඒ අගයන්ගෙන්ම
නොව, වෙබ් අඩවියට ගැලපෙන ලෙස අඩු කර `liquid` ද්‍රව්‍ය පැතිකඩට යෙදුවා
(`src/ui/glass/optics.ts` හි `REFRACTION_PROFILES`): තුනී දාර පටිය (×0.72),
තද නමුත් සීමා කළ වර්තනය (×2.15, උපරිම 34 px), කියවිය හැකි වර්ණ විසිරීම
(0.38) සහ තද කළ දිලිසුම (×1.35). මෙය ලැබෙන්නේ රූප/අහස මත ඇති පැහැදිලි
වීදුරුවලට පමණි — ප්‍රධාන ශීර්ෂය, workspace topbar එක සහ සාදර පිළිගැනීමේ
තිරය. මෙනු සහ සංවාද පෙට්ටි කලින් තිබූ පරිදිම `frosted` ද්‍රව්‍යයෙන්
කියවීමට පහසුව පවතී. වෙනත් කිසිදු හැසිරීමක්, පිරිසැලසුමක් හෝ ප්‍රවේශ්‍යතා
ගුණයක් වෙනස් වී නැත.

| පරීක්ෂාව | ප්‍රතිඵලය |
| --- | --- |
| `npm test` හි විධාන | ගොනු 150ක් හා පරීක්ෂණ 1622ක්. මුල් ධාවනයේ අසමත් වූ එකම එක වාර්තාවේ හැෂ් පරීක්ෂාවයි; වාර්තාව යාවත්කාලීන කළ පසු `npm run test:test-results` නැවත සමත්ය. අවසාන අසමත් ගණන 0 fail වේ. |
| `npm run test:design` | liquid පැතිකඩ පරීක්ෂණය අලුතින් එක් කර, පරීක්ෂණ 29ම සමත්. |
| `npm run lint`, `npm run build` | සමත්. gzip කළ ප්‍රධාන JS ගොනුව 101.7 kB යි (සීමාව 120 kB). CSS 103.0 kB යි; CSS ගොනුවට අලුත් නියමයක් එක් කළේ නැත. |
| `npm run test:python` | `COSMORA_AI_v3` පරීක්ෂණ 107ම සමත් (අතථ්‍ය පරිසරයක). |
| Browser E2E | මෙම පරිසරයේ Chromium බාගත කිරීමට අවසර නැති නිසා ධාවනය කළේ නැත — NOT MEASURED. සැබෑ දෘශ්‍ය ප්‍රතිඵලය preview සේවාදායකයෙන් තහවුරු කළ යුතුය. |

කිසිවක් push, merge හෝ deploy කළේ නැත.

---

## ස්වයංක්‍රීය කාර්ය සාධන පද්ධතිය (Auto Performance) — 2026-12-29

`arena/990ccee0-sebro2011-cosmora` ශාඛාවේ පරීක්ෂණයි. අදාළ කේතයට සහ පරීක්ෂණවලට
ගැලපෙන හැෂ් අගයන් `docs/test-results.json` හි ඇත (0 fail).

උපාංගයේ පිරිවිතර (CPU හර, මතකය, GPU ශ්‍රේණිය, ජාල වේගය/වර්ගය, බැටරි තත්ත්වය,
දත්ත ඉතුරුම් තත්ත්වය) හඳුනාගෙන මුළු අඩවියේම කාර්ය සාධන මට්ටම
(`eco` / `lite` / `balanced` / `ultra`) ස්වයංක්‍රීයව තෝරන පද්ධතියක් එක් කළා
(`src/performance/`). සැබෑ frame වේලාවන් දිගටම මැන, අඛණ්ඩ පීඩනයේදී මට්ටම
පහතටද, උපාංගය ස්ථායී වූ විට සෙමින් ඉහළටද ගෙන එන runtime governor එකක්ද ඇත.
වීදුරු කාචය, 3D දර්ශන සහ NOVA orb අලංකරණය එම මට්ටමට අනුගත වේ. පරිශීලකයා
තෝරාගත් `optimized` / `high` තත්ත්වයන්ට ස්වයංක්‍රීයකරණය කිසිවිටෙක අභිබවා නොයයි.

| පරීක්ෂාව | ප්‍රතිඵලය |
| --- | --- |
| `npm test` හි විධාන | ගොනු 150ක් හා පරීක්ෂණ 1621ක්. මුල් ධාවනයේ අසමත් වූයේ වාර්තා පරීක්ෂණ 2කි; වාර්තාව යාවත්කාලීන කළ පසු `npm run test:test-results` නැවත සමත්ය. අවසාන අසමත් ගණන 0 fail වේ. |
| `npm run test:auto-performance` | නව පරීක්ෂණ 9ම සමත් — පිරිවිතර සීමා, ජාල/බැටරි සීමා, governor හි hysteresis සහ ප්‍රකාශන බසය. |
| `npm run test:python` | `COSMORA_AI_v3` පරීක්ෂණ 107ම සමත් (අතථ්‍ය පරිසරයක, අගුළුලූ අවශ්‍යතාවලින්). |
| `npm run lint`, `npm run build` | සමත්. gzip කළ ප්‍රධාන JS ගොනුව 101.5 kB යි (සීමාව 120 kB). CSS 103.0 kB යි. |
| Browser E2E | මෙම පරිසරයේ Chromium බාගත කිරීමට අවසර නැති නිසා ධාවනය කළේ නැත — NOT MEASURED. සැබෑ උපාංග GPU/ජාල තත්ත්වයන්ද මැන නැත. |

කිසිවක් push, merge හෝ deploy කළේ නැත.

---

## Liquid Glass දෘශ්‍ය එන්ජිම වැඩිදියුණු කිරීම — 2026-12-29

`main` හි `fcc15bd` මත පදනම් වූ `arena/990ccee0-sebro2011-cosmora` ශාඛාවේ පරීක්ෂණයි.
අදාළ කේතයට සහ පරීක්ෂණවලට ගැළපෙන හැෂ් අගයන් `docs/test-results.json` හි ඇත (0 fail).

ස්ථාපිත `bilalgursen/liquid-glass` කුසලතාවය ආරක්ෂක විගණනයකින් පසු එහි
`npx shadcn` ස්ථාපන විධානය ක්‍රියාත්මක නොකර, එහි ද්‍රව්‍ය මූලධර්ම
(ද්‍රව්‍ය තුන: liquid / frosted / hybrid, දාර ආලෝකය කර්සරය අනුගමනය කිරීම, පීඩන ආලෝකය)
Cosmora හි පවතින එන්ජිමටම යෙදුවා. ඉහළින්ම ලියූ තොරතුරු:

| පරීක්ෂාව | ප්‍රතිඵලය |
| --- | --- |
| `npm test` හි විධාන | ගොනු 149ක් හා පරීක්ෂණ 1612ක්. මුල් ධාවනයේ අසමත් වූ එකම එක වාර්තාවේ හැෂ් පරීක්ෂාවයි; වාර්තාව යාවත්කාලීන කළ පසු `npm run test:test-results` පරීක්ෂණ 5ම සමත්ය. එමනිසා අවසාන අසමත් ගණන 0 fail වේ. |
| `npm run test:python` | `COSMORA_AI_v3` පරීක්ෂණ 107ම සමත් (Python 3.11 අතථ්‍ය පරිසරයක, අගුළුලූ අවශ්‍යතාවලින්). පද්ධති Python එකේ NumPy නැති බැවින් එම විධානයෙන්ම සෘජුව ධාවනය කළ නොහැකි විය. |
| `npm run lint` සහ `npm run check:bundle` | TypeScript සහ ESLint සමත්. සේවාදායක කේතය සහ `api/index.js` ගැලපේ. |
| `npm run build` | සමත්. gzip කළ ප්‍රධාන JS ගොනුව 97.5 kB යි (සීමාව 120 kB). මුළු JS ප්‍රමාණය 2085.3 kB, CSS ප්‍රමාණය 103.0 kB සහ PWA පෙර ගබඩාව 4.26 MiB යි. |
| `scripts/e2e/liquid-glass.mjs` | මෙම පරිසරයේ Chromium බ්‍රවුසරය බාගත කිරීමට අවසර නැති නිසා ධාවනය කළේ නැත — NOT MEASURED. JSDOM සහ ඒකක පරීක්ෂණවලින් වර්තනය, ද්‍රව්‍ය සහ ප්‍රවේශ්‍යතා ගිවිසුම් තහවුරු කළා. |
| `displacement()` වේගය | 1284 × 68 px තීරයක මධ්‍යස්ථ කාලය 1.19 ms, 95 වැනි ප්‍රතිශතකය 1.76 ms (වාර 150). මෙය සේවාදායක CPU එකකි; සැබෑ දුරකථන වේගය මෙයින් තහවුරු නොවේ. එකම ප්‍රමාණයේ කාච සිතියම දැන් එක්වරක් පමණක් සාදයි. |

වෙනස්කම්: වර්තන දර්ශකය (IOR) 1.46 ට අගුළුලූ Schlick Fresnel අනුපාතය, වක්‍ර දාරයේ
වර්ණ විසිරීම (dispersion 0.22), මතුපිට ඝනකමට අනුව වර්තන පරිමාණය, පෙන්වා ඇති තැන
වීදුරුව පැහැදිලි වන ගතික විනිවිදභාවය, තිරයෙන් පිටත කාචවල දෘශ්‍ය වැඩ නැවැත්වීම,
ද්‍රව්‍ය ප්‍රභේද (මාර්ග සංචාලනය හා සාදර පිළිගැනීමේ තිරවලට liquid, මෙනු හා සංවාදවලට frosted),
පුද්ගලිකරණ වර්ණය වීදුරු පැහැය ලෙස යෙදීම. පවතින ගුණාත්මක මට්ටම් (solid / lite /
balanced / ultra), අඩු චලනය, අඩු විනිවිදභාවය, ඉහළ වෙනස සහ පද්ධති වර්ණ තත්‍යයන්
ඒ ආකාරයෙන්ම රැකී ඇත. කිසිදු බාහිර ස්ක්‍රිප්ටයක් ක්‍රියාත්මක කළේ නැත, නව පැකේජයක්
ස්ථාපනය කළේ නැත, push, merge හෝ deploy කළේ නැත.

---

## Cosmora පුද්ගලික සැකසුම් — 2026-12-29

`main` හි `8621a1e` මත පදනම් වූ දේශීය `feat/cosmora-personalization-8621a1e` ශාඛාවේ පරීක්ෂණයි.
අදාළ කේතයට සහ පරීක්ෂණවලට ගැළපෙන හැෂ් අගයන් `docs/test-results.json` හි ඇත.

| පරීක්ෂාව | ප්‍රතිඵලය |
| --- | --- |
| `npm test` හි විධාන | ගොනු 149ක් හා පරීක්ෂණ 1610ක්. ස්වාධීන විධාන කාණ්ඩ වශයෙන් ධාවනය කළා. මුල් ධාවනයේ Guardian පරීක්ෂණ 21ක් පමණක් වාර්තා වීම නිසා එම ගොනුව නැවත වෙනම ධාවනය කර 28ම තහවුරු කළා. |
| `npm run test:python` | `COSMORA_AI_v3` පරීක්ෂණ 107ම සමත්. |
| `npm run lint`, `npm run build`, `npm run check:bundle` | සමත්. gzip කළ ප්‍රධාන JS ගොනුව 96.4 kB සිට 97.2 kB දක්වා වැඩි විය. සීමාව 120 kB යි. මුළු JS ප්‍රමාණය 2084.6 kB, CSS ප්‍රමාණය 102.8 kB සහ PWA පෙර ගබඩාව 4.26 MiB යි. |
| `scripts/e2e/personalization.mjs` | භාෂා තුන, කුඩා තිර, යතුරුපුවරු පාලනය, axe, සුරැකීම, අවලංගු කිරීම, පෙරනිමි සැකසුම්, ටැබ් අතර සමමුහුර්ත කිරීම සහ සුරැකීම අවහිර වූ විට හැසිරීම සමත්. |

මුල් පිටුවේ සඟවා ඇති කොටස් සඳහා APOD, ISS හෝ ග්‍රහක දත්ත ඉල්ලීම් නැවත පූරණයේදී සිදු නොවූ බව පරීක්ෂා කළා.
අඟහරු තෝරා තිබියදී පෘථිවි රූපය කලින් පූරණය නොවූ බවත් තහවුරු කළා.
මෙම පරීක්ෂාවලදී Chromium මත තිර ප්‍රමාණ අනුකරණය කර බාහිර ඉල්ලීම් අවහිර කළා.
සජීවී දත්ත සේවාවල තත්ත්වය හෝ සැබෑ උපාංගවල වේගය මෙම ප්‍රතිඵලවලින් තහවුරු නොවේ.

---

## Historical run — 2026-12-29 (Liquid Glass)

`main` ශාඛාවේ `de136e8` පිටපතට දේශීයව කළ වෙනස්කම් සඳහා
`docs/test-results.json` හි පරීක්ෂණ ගණන සහ ගොනුවල හැෂ් අගයන් යාවත්කාලීන කර ඇත.

| පරීක්ෂාව | ප්‍රතිඵලය |
| --- | --- |
| `npm test` | ගොනු 149ක පරීක්ෂණ 1607න් 1606ක් මුල් වරට සමත් විය. අසමත් වූයේ පැරණි වාර්තාවේ හැෂ් අගයන් සසඳන පරීක්ෂාවයි. |
| `npm run test:test-results` සහ `npm run test:docs-links` | වාර්තාව යාවත්කාලීන කළ පසු වාර්තා පරීක්ෂණ 5ම හා ලේඛන සබැඳි පරීක්ෂණ 3ම සමත් විය. නැවත පරීක්ෂා කළ ප්‍රතිඵල ඇතුළුව අසමත් පරීක්ෂණ ගණන 0යි. |
| `npm run test:python` | `COSMORA_AI_v3` පරීක්ෂණ 107ම සමත් විය. Python 3.12 භාවිත විය. |
| `npm run lint` සහ `npm run check:bundle` | TypeScript සහ ESLint සමත් විය. සේවාදායකයේ කේතය සහ `api/index.js` ගැළපේ. |
| `npm run build` | PWA ගොනු 155ක්, 4.24 MiB. gzip කළ මුල් JS ගොනුව 94.4 සිට 96.4 kB දක්වා වැඩි විය. සීමාව 120 kB යි. විශාලතම කොටස 176.5 kB යි. මුළු JS ප්‍රමාණය 2078.3 kB සහ CSS ප්‍රමාණය 100.5 kB යි. |
| `npm run test:e2e -- --strict` | පිටු 9කට 1280, 640, 427 හා 320 px පළල පරීක්ෂා කළා. 1280 px දී axe පරීක්ෂාවට බරපතළ දෝෂ හමු නොවීය. යෙදුම නැවත ගොඩනැගීම අතරතුර නතර වූ පරීක්ෂාව වෙනම ධාවනය කළ විට සමත් විය. |
| `npm run test:v4:browser` | විද්‍යාගාර 15ක් පළල 3කදී, අන්තර්ජාලය නැතිව PWA නැවත විවෘත කිරීම, NOVA, අඟහරු ත්‍රිමාණ දසුන හා WebGL රහිත ස්පර්ශ පාලන සමත් විය. |

### වීදුරු දාර සහ ක්‍රියාකාරීත්වය

ස්ථානීය සේවාදායකයකින් `dist` විවෘත කර `scripts/e2e/liquid-glass.mjs` ධාවනය කළා.
`PORT` යනු සේවාදායකයේ අංකයයි. `CHROMIUM` සඳහා බ්‍රවුසරයේ ගොනු මාර්ගයත්
`QA_MODULES` සඳහා `playwright-core` සහ `pngjs` ස්ථාපනය කළ පරීක්ෂණ ෆෝල්ඩරයත් සකසන්න.

- එකම ඉරි සහිත පසුබිමට වර්තනය එක් කළ විට රතු වර්ණ නාලිකාවේ සාමාන්‍ය නිරපේක්ෂ වෙනස ඉහළ 53.69, මැද 0 හා පහළ 53.93 විය. අගයන් 0 සිට 255 දක්වා පරිමාණයකි.
- මවුස් චලන 100ක් එකවර යැවීමේදී අමතර WebGL ඇඳීමක් පමණක් සිදු විය. ඊළඟ මිලිතත්පර 350 තුළ තවත් ඇඳීම් සිදු නොවීය. WebGL සම්බන්ධය බිඳුණු විට SVG වෙතත් දිගටම රාමු ප්‍රමාද වූ විට සැහැල්ලු දසුන වෙතත් මාරු විය.
- 1284 × 68 px පටියකට `displacement()` හරහා සාදන සිතියම 144 KiB යි. Node 24 හි මුල් වාර 25ට පසු වාර 150ක මධ්‍යස්ථ කාලය 2.96 ms සහ 95 වැනි ප්‍රතිශතකය 7.53 ms විය. PNG කේතනය සහ තිරයට ඇඳීම එම කාලයට ඇතුළත් නැත.
- යතුරුපුවරුව, ඉහළ වර්ණ වෙනස, පද්ධති වර්ණ, චලනය හා විනිවිදභාවය අඩු කිරීම සහ Eco සැකසුම් පරීක්ෂා කළා. සිංහල, දෙමළ හා ඉංග්‍රීසි භාෂාවලින් `Saved` සහ `NOVA` පිටුවල 320 සිට 1366 px දක්වා පළල 9කදී අන්තර්ගතය තිරය ඉක්මවා නොගියේය.

Chromium 152 සහ SwiftShader මත WebGL2 කේතය ධාවනය කළා. උසස් GPU වර්ගීකරණය අනුකරණය කළ බැවින් සැබෑ දුරකථන හෝ GPU වේගය මෙයින් තහවුරු නොවේ. NASA සිතියම් කොටස්, YouTube කුඩා රූප හා ප්‍රජා වීඩියෝ සේවාව සජීවීව තහවුරු කිරීමට නොහැකි විය.

---

## Historical run — 2026-12-29 (before the Liquid Glass update)

The working tree is based on `main` at `710d32a`. `docs/test-results.json`
records the suite counts and the source and script hashes for this revision.

| Command | Result |
| --- | --- |
| `npm ci --no-audit --no-fund` | 851 packages installed from the lockfile |
| `npm run lint` | TypeScript and ESLint passed |
| `npm test` | **1602 pass / 0 fail / 0 skipped** across **149** test files |
| `npm run test:python` | 107 tests passed in `COSMORA_AI_v3` with Python 3.12 |
| `npm run build` | 154 PWA entries, 4.23 MiB. Gzip sizes were 94.4 kB for the entry, 176.5 kB for the largest chunk, 2074.8 kB for all JS and 99.7 kB for CSS. |
| `npm run check:bundle` | `api/index.js` matches the server source |
| `npm run audit:env -- --dist` | 75 names, 0 undocumented. The scanner detected no credentials in the browser build. |
| `npm audit --omit=dev` | 0 reported production dependency advisories |
| `npm run check:diagnostics` | 11/11 local checks passed |
| `npm run test:e2e -- --strict` | Chromium passed 9 routes at 4 widths, axe checks, drawer and palette interactions, the welcome screen, APOD archive and ambient playback. |
| `npm run test:v4:browser` | All 15 labs at 320, 390 and 1366 px. Offline reload, NOVA handoff and the non-WebGL fallback passed. |
| `npm run test:earth-smoke` and `npm run test:stats-calibration` | All 22 render checks per locale and the statistical calibration passed. |

The APOD interaction tests use a fixed image record in an isolated browser
context. The offline test runs with the service worker active. PGlite replayed
all forward SQL migrations in order with simulated Supabase-managed schemas.
Compare the target project’s migration history before deploying the storage
version change. No hosted database was modified.

Both local deployment probes returned HTTP 200. Requests to the existing
production home page and `/api/nova/config` returned HTTP 429 from this
environment, so these tests cannot establish production availability.

---

## Historical run — 2026-12-28 (device-only workspace), branch `arena/16a8d00c-sebro2011-cosmora`

Every row below was executed on this branch; nothing is carried over from an
earlier run. `docs/test-results.json` holds the same numbers in machine-readable
form, and `npm run test:test-results` fails when the two disagree with each
other **or** with the tree (it hashes `scripts/`, `src/`, `server/` and the CI
workflow, so a green table cannot outlive the code it describes).

| Command | Result |
| --- | --- |
| `npm ci --no-audit --no-fund` | clean, 851 packages from the committed lock |
| `npm run lint` | **clean** — `tsc --noEmit` *and* ESLint: 0 errors, 0 warnings |
| `npm test` (full chain) | **1597 pass / 0 fail / 0 skipped** across **149** test files |
| `npm run build` | exit 0 · 153 precached PWA entries (4.22 MiB) · `check:pwa` ok · `check:bundle-size` ok (entry 94.1 kB gzip, largest chunk 176.5 kB, all JS 2066.8 kB, CSS 99.5 kB) |
| `npm run check:bundle` | `api/index.js` regenerated from `server/` and committed — in sync |
| `npm run audit:env` | 53 variables · 0 undocumented · no secret reachable from browser code |
| `npm run test:e2e` | NOT MEASURED — Playwright is not installed in this sandbox (the probe reports the same, as before) |
| `python -m unittest discover -s tests` (`COSMORA_AI_v3`, pinned requirements, Python 3.11) | **107 tests / 0 failures** in 1.1 s |

What changed in this pass, and what proves it:

| Change | Evidence |
| --- | --- |
| The workspace is device-only; the cloud workspace is gone | `src/data/localSupabaseClient.ts`, `src/auth/AuthProvider.tsx` (`status: 'loading' \| 'ready'`, `deviceOnly: true`); no sign-in, outbox, sync or `/api/workspace/config` anywhere in `src/` |
| Device identity is created once and behaves like an account without one | `scripts/test-device-auth.mjs` (12) — identity, durable state, row adoption |
| Cloud data can still be rescued | `scripts/test-cloud-export.mjs` (9) — `cosmora-cloud-export-v1` validation, id-preserving upsert, `user_id` re-keying; read-only CLI `scripts/migrate-cloud-to-device.mjs` |
| Search works over the browser tables | `scripts/test-workspace-search.mjs` (6) — the device `nova_search` returns the SQL contract (`<mark>` snippet, rank, limit clamp) and the surface's gate, debounce, scope chips, retry and keyboard paths |
| No sign-in anywhere: the account API, the CosmoVision upload/report/moderation dialogs and the last "Sign in…" copy are deleted | `scripts/test-device-auth.mjs` (9, rewritten) — `auth` exposes no sign-in/sign-up/sign-out/password method, one identity, nothing to sign out of; 71 retired `sf*` keys removed with exact en/si/ta parity (`test:phase8c`) |
| Chat is honest about where it lives **and lives in the same store as everything else** | `scripts/test-workspace-chat.mjs` (28) — both turns land in `nova-local-db:conversations`/`messages` owned by `device-local-user`, nothing is posted to `/api/nova/chat`, the tables are capped and clamped by the data plane, and a pre-tables thread is imported once and its key deleted |
| Every surface says "this device" | `scripts/test-workspace-settings.mjs` (11), `test-workspace-modules.mjs` (13, incl. the private Star Library), `test-workspace-home.mjs` (13), copy in `src/i18n/{en,si,ta}` |
| The docs describe what ships | `docs/TECHNICAL_ARCHITECTURE.md` § *Auth and data plane*, `docs/nova/DEPLOYMENT_TROUBLESHOOTING.md` rewritten, `/api/workspace/config` removed from `docs/API_STATUS_REPORT.md` and `docs/nova/API_INVENTORY.md` (48 routes) |
| `check:deployment` probes what the app actually calls | rewritten to `/api/nova/config` + `/`; it no longer reports a removed route as a misconfiguration |

The suite is smaller than the previous pass (1637 → 1597) because the tests that
asserted cloud-only behaviour — provider fallback ladders, `/api/nova/chat`
error taxonomy, workspace sync/outbox, cloud config probing — describe paths
that no longer exist. They were deleted rather than kept green against dead
code; the device engine's own coverage (`test:nova-chat`, 12 tests) and the
historical-thread announcement test in `test-phase7-1` remain.

The dependency audit keeps its previous result: advisories remain in the build
chain and were not blindly "fixed".

---

## Previous full run: 2026-11-18 (audit pass), branch `arena/9805b9df-asa-asan`

Verified in this pass, on this branch, against `main` @ `7b792bc`. Everything below was
executed; nothing is carried over from an earlier run. The count moved from 1082 to 1086
when the analyst follow-up added three cases and the home-preview suite gained one; the
`COSMORA_AI_v3` figure is the last recorded run of that suite and is marked as such.

| Command | Result |
| --- | --- |
| `npm ci --no-audit --no-fund` | clean, 719 packages |
| `npm run lint` (`tsc --noEmit`) | **clean** |
| `npm test` (full chain, 40 scripts) | **1086 pass / 0 fail / 0 skipped** across **86** test files |
| `npm run build` | exit 0 · 164 precached PWA entries · `check:pwa` ok |
| `npm run build:api` + `npm run check:bundle` | `api/index.js` regenerated from `server/` and in sync after commit (the check fails while the regenerated bundle is uncommitted — that is its purpose) |
| `npm run audit:env` | 34 variables · 0 undocumented · no secret reachable from browser code |
| `python -m unittest discover -s tests` (`COSMORA_AI_v3`) | **103 tests / 0 failures** in 2.5 s (79 pre-existing + 24 new); re-run in a fresh venv this pass, same result |
| `python scripts/run_experiments.py --synthetic --quick --locations colombo` | exit 0 · 27 s · all artefacts written (`effective_config.json` included) |

New suites added in this pass:

| Suite | Result |
| --- | --- |
| `npm run test:earth-rate-memory` | 10 pass (expiration, no-op sweeps, cap ordering, 30,000-client bound, unchanged 429 contract, spoofed `X-Forwarded-For`) |
| `npm run test:home-cards` | 7 pass (PR #73 — honest "complete years", in-progress year marked provisional, cached APOD states why/when and retries) |
| `COSMORA_AI_v3/tests/test_d20_calendar_features.py` | 4 pass |
| `COSMORA_AI_v3/tests/test_d17_d18_d19_d21_repairs.py` | 20 pass |
| `scripts/test-earth-analyst.mjs` (cases 32–33) | asserts `retries < attempts` and `retries == Σ(attempts−1)` at the route level, and that OLS and Theil–Sen share one window while diverging only under leverage |

Dependency audit: the pre-existing dev-chain advisories on `main` are unchanged and were
not blindly "fixed". CI was not run from this sandbox (nothing was pushed); the local
equivalents of every CI step were run.

---

## Historical run: 2026-11-13, branch `arena/8a962084-asa-asan`

Kept for comparison. These numbers describe that branch, not the current one.

| Command | Result |
| --- | --- |
| `npm run lint` (`tsc --noEmit`) | clean |
| `npm run build` | exit 0 · 89 JS chunks · entry **543.90 kB raw / 170.25 kB gzip** (was 920.85 / 245.83 before the locale split) · `si` 173.34 kB / 37.30 kB gzip on demand · `ta` 202.58 kB / 37.76 kB gzip on demand · CSS 63.65 kB gzip |
| `npm test` | **890 pass / 0 fail** across **78** test scripts |
| `npm run test:guardian` | 56 pass / 0 fail (core 28 · monitor/routes 22 · dashboard 6) |
| `npm run test:rate-limit` | 9 pass / 0 fail |
| `npm run test:nova-diagnostics` | 23 pass / 0 fail (model-list evidence; a 404 on a listed id yields `suggestedModel` + a pin instruction; `modelAttempts` keeps each alternative id's status) |
| `npm run test:a11y` | 7 + 5 pass / 0 fail (keyboard reachability; no nameless icon button; label scripts) |
| `npm run test:any-budget` | 3 pass / 0 fail (explicit `any` = **0**; strict mode on; **the detector is itself tested** against 9 positive and 6 negative fixtures) |
| `npm run test:docs-links` | 3 pass / 0 fail (every internal link resolves; no orphan documents) |
| `npm run test:security-headers` | 11 pass / 0 fail (prod CSP has no inline script; dev keeps Vite's; proxy trust bounded; live response header matches the policy) |
| `npm run test:process-guards` | 4 pass / 0 fail (log once → exit 1; rejections non-fatal) |
| `npm run test:hygiene` | 6 pass / 0 fail (one lockfile, name/version agreement, no hardcoded versions, CI uses npm ci) |
| `npm run test:nova-routes` | 4 pass / 0 fail (4 paths routed and identical; `/api/nasa-ai` no longer 404s) |
| `npm run test:space-news` | 13 pass / 0 fail (incl. the Guardian news key: canonical name, deprecated alias, canonical-wins precedence, neither configured) |
| `npm run audit:env` | exit 0 · 31 variables · 0 undocumented · no secret reachable from browser code (was failing on a string literal, and blind to names reached through a constant) |
| `npm run test:focus-trap` | 3 pass / 0 fail (Tab wrap, focus restore, wiring of all 4 overlays) |
| `npm run test:contrast` | 7 pass / 0 fail (WCAG ratios computed from `tokens.css` + `nova-tokens.css`; documented numbers re-verified) |
| `npm run test:a11y` | 7 pass / 0 fail (no pointer-only control; `activateOnKey`; Escape wiring; focus ring CSS) |
| `npm run check:pwa` | post-build: 165 precached entries, external registration, no inline scripts |
| `npm run test:nasa-cache` | 16 pass / 0 fail (TTL cache, honest `cached`/`fetchedAt`, outages never served from cache, client timeouts, JPL fallback shape + AU→km/lunar conversion, JPL date parsing, derived answers never stored under the live key, 503 carries its reason) |
| `npm run test:workspace-chat` · `test:workspace-settings` | 21 and 11 pass (device-only chat) |
| `npm run test:forge` | 224 pass / 0 fail |
| `npm audit` | 6 advisories (2 low, 4 moderate), all in the build chain |
| `npm start` → `GET /api/health` | 200 after the `tsx` fix (it crashed on `node server.ts`; see the audit's C1) |
| `esbuild server/vercelEntry.ts` vs committed `api/index.js` | byte-identical |

### Suites added since 2026-11-12

| Suite | Tests | What it pins |
| --- | --- | --- |
| `scripts/test-guardian-core.mjs` | 28 | store CAS/TTL/counters/leases, breaker races across two coordinators, fleet budgets, Postgres adapter (no key in a URL, typed timeouts), factory key validation |
| `scripts/test-guardian-monitor.mjs` | 22 | sweep results, incident audit, metered skip vs deep sweep, circuit-open skip, deadline skips, analytics with `null` availability, recovery verification re-opening a breaker, admin/cron auth failing closed, scrubbing (incl. the news key, kept out of the Guardian's own readiness bucket) |
| `scripts/test-guardian-ui.mjs` | 6 | incident rendering, unprobed provider is "no data", instance-local store labelled, token never in a URL, outage shows its code, metered labels |
| `scripts/test-request-rate-limit.mjs` | 9 | exact `max` boundary, 429 + `Retry-After`, window reset, per-client isolation, per-limiter stores, `skip()`, prune, **bounded growth under 5,200 clients**, `req.ip` over headers |

### Locale split — what changed and what proves it

The three languages no longer ship together. English is imported statically;
Sinhala and Tamil are dynamic imports requested on first selection (or before
first paint for a returning reader, from `main.tsx`).

| Evidence | Result |
| --- | --- |
| Data integrity | all nine dictionaries dumped to JSON before and after the move → **byte-identical** |
| Key parity | **1,688 keys** in each of en/si/ta bundles, 0 missing (the parity suites still read the three-language aggregators) |
| Switching | `i18n.changeLanguage('si')` → `නාසා විශ්ව ගවේෂකය`; `'ta'` → `நாசா விண்வெளி ஆய்வு மையம்`; back to `'en'` → English |
| First load | entry **245.83 → 170.25 kB gzip (−31 %)**; si 37.3 kB and ta 37.8 kB only when needed |
| Tests updated for the async contract | `test-workspace-shell`, `test-workspace-home`, `test-forge-ui`, `scripts/i18n-audit.mjs` — none of their assertions were removed; they now load the bundles before comparing |

### What the 2026-11-13 run does not cover

Same limits as before, stated again because they still apply: no outbound NASA,
Gemini, OpenRouter, Arena or Supabase traffic from this environment, no browser
automation (jsdom for DOM tests), and the Guardian's SQL migration has not been
executed against PostgreSQL. The Guardian's distributed claims are proven with two
coordinators over one store, not across processes.

---

## Earlier run — 2026-11-12, branch `arena/ad469a17-asa-asan`

`npm test` then ran 44 suites: `lint`, `test:api-routes`, `test:apod`, `test:earth`,
`test:nova-chat`, `test:nova-diagnostics`, `test:space-videos`, `test:space-news`,
`test:community`, `test:ai-viewer`, `test:welcome`, `test:earth-server`,
`test:earth-analyst`, `test:earth-analyst-ui`, `test:space-build-security`,
`test:security-performance`, `test:workspace` (17 sub-suites), `test:nasa`,
`test:forge` (11 sub-suites).

## Suites added on this branch

| Suite | Tests | What it pins |
| --- | --- | --- |
| `scripts/test-solar-weather.mjs` | 5 | both published SWPC shapes, official-vs-estimated Kp precedence, NOAA G-scale, outage → 503, last-measured sample marked stale |
| `scripts/test-solar-weather-dom.mjs` | 3 | panel states `live`/`stale`/`sample` and their labels, "not reported" solar wind |
| `scripts/test-nasa-archive.mjs` | 10 | normalisation from real fields only, dropped malformed rows, encoded preview URLs for spaced ids, allowlist, TTL cache, typed failures, route contract |
| `scripts/test-nasa-archive-client.mjs` | 4 | failure is not an empty success, retry not cached, no fabricated ids in the module |

## What these tests do not cover, and cannot here

- **No live network.** Outbound access from this environment reaches the package
  registries and GitHub only. NOAA SWPC, `images-api.nasa.gov` and `api.nasa.gov`
  are exercised through injected `fetch` implementations, not real endpoints.
  Live behaviour is **unverified** and stated as such in the reports.
- **No browser.** No Playwright/Chromium is available, so there are no screenshot
  or pixel assertions. UI tests run in jsdom and assert DOM contracts and copy.
- **No provider keys.** Gemini/OpenRouter/Arena are tested through injected
  adapters. The production diagnostics output is recorded in
  `docs/API_STATUS_REPORT.md`; it is evidence about the deployment, not a test.

## Follow-up run — branch `arena/f34c77a3-asa-asan`, 2026-11-12

- Node 22.22.3; `npm install --no-package-lock --ignore-scripts`: succeeded,
  reported 6 advisories (2 low, 4 moderate). `npm audit --omit=dev` could not run
  without an npm lockfile; no claim is made about production-only advisories.
- `npm test`: exit 0, 707 passed, 0 failed, 0 skipped (sum of node:test suite
  summaries). Includes TypeScript `tsc --noEmit`, API, NASA, NOVA, Earth, security,
  workspace and Forge tests. Remote calls are mocked where tests use stubs.
- `npm run test:earth-server`: 19 passed including the new validation, cache
  precision and untrusted-forwarded-header regression tests.
- `npm run build`: exit 0; API bundle and Vite/Workbox output generated, 158
  precache entries; Vite warned about chunks over 500 kB (entry 907.66 kB).
- PWA install/offline behavior, responsive real-browser/device rendering, live
  NASA APIs, live AI providers, and production authentication were not tested.

### Additional Earth/PWA follow-up (same branch and date)

- `npm run test:earth`: 31 passed; `npm run test:earth-server`: 23 passed.
- After all follow-up changes, `npm test`: exit 0, 713 passed, 0 failed,
  0 skipped; `npm run build`: exit 0 with the existing large-chunk warning,
  Workbox generated 158 precache entries. PWA cache routing is checked by a
  configuration regression test, not by a real browser offline test.
- Tests simulate POWER and provider configuration; they do not verify live NASA
  or remote AI responses. Real-device visual, accessibility and PWA checks remain
  outstanding.

### NeoWs and EPIC follow-up (same branch and date)

- `npm run test:api-routes`: passed, including new stubbed tests for NeoWs and
  EPIC failures, malformed data, legacy sample rejection and null EPIC metadata.
  The radar outage check is source-level, not a rendered UI test.
- Final `npm test`: exit 0, 718 passed, 0 failed, 0 skipped; includes TypeScript,
  API, security, NASA, NOVA, Earth and workspace suites.
- `npm run build`: exit 0; Workbox generated 158 precache entries; Vite warned
  that some chunks exceed 500 kB.
- No live NASA/AI, browser rendering, real notification, or real-device tests
  were performed. Stub tests do not prove current upstream schema or availability.

### APOD, Exoplanet Archive and ISS follow-up (same branch and date)

- New injected-fetch tests cover APOD date cache separation, invalid dates,
  failure and legacy sample rejection; Exoplanet Archive failure/sample handling;
  ISS no-fix, timestamp and stale-fix handling. Some UI integrity checks are
  source-level rather than rendered browser tests.
- An initial `npm test` failed in `test-workspace-dom`: its hard-coded APOD date
  differed from the requested date and the new validation correctly rejected it.
  The fixture was corrected to return the requested date; final `npm test` exit 0,
  725 passed, 0 failed, 0 skipped.
- `npm run build` exit 0, 158 Workbox precache entries; large chunks still warned.
  TypeScript is included in `npm test`. Live NASA and AI calls, real browser
  rendering, PWA lifecycle, and real ISS pass predictions were not tested.

### NOVA / translation follow-up (same branch and date)

- `scripts/test-translation-chat.mjs`: five tests pass for input validation,
  distinct-content caching, provider failure and malformed output, rejection of
  legacy fallback, local AI fallback, multilingual byte-aware history limits,
  and Express rate limiting. Gemini calls were simulated.
- Final `npm test`: exit 0, 730 passed, 0 failed, 0 skipped. `npm run build`:
  exit 0, Workbox generated 158 precache entries, with the large-chunk warning.
- No real AI provider responses, translation accuracy, live NASA API calls,
  PWA lifecycle or mobile-device layouts were verified in this environment.

### Mars rover imagery follow-up (same branch and date)

- `node --import tsx --test --test-force-exit scripts/test-mars-photos.mjs`:
  3 passed. Stubbed tests cover validation, caching, image normalization,
  empty/malformed/upstream failure and pagination, plus jsdom gallery success
  and unavailable/retry rendering. Retry and page navigation interactions,
  loading rendering and real browser layouts were not separately exercised.
- `npm run lint`: exit 0. Full `npm test`: exit 0, 733 passed, 0 failed,
  0 skipped. `npm run build`: exit 0; 159 PWA precache entries and a
  large-chunk warning. NASA and real devices were not tested live.

### News feed integrity follow-up (same branch and date)

- `scripts/test-news-feed-integrity.mjs`: 2 passed for stubbed current `items`
  schema, caching and labelled failure fallback; feed safeguards are checked
  at source level, not by a browser interaction test.
- `npm run lint`: exit 0; `npm test`: exit 0, 735 passed, 0 failed or skipped;
  `npm run build`: exit 0, 159 PWA precache entries with large-chunk warning.
  No live news, NASA or translation provider was contacted.

### News status follow-up (same branch and date)

- `scripts/test-news-feed-integrity.mjs`: 4 tests passed, including stubbed
  structured empty/partial/error/malformed responses, client cache/refresh and
  jsdom outage, retry to empty and refresh to provider result. No real upstream
  or real browser/device test was performed; timeout duration and stale-request
  race were not separately exercised.
- `npm run lint` exit 0; `npm test` exit 0, 737 passed, 0 failed or skipped;
  `npm run build` exit 0, 159 PWA precache entries, large-chunk warning persists.
  `git diff --check` passed.

### News rate limiter / proxy trust audit (2026-11-12)

- The first targeted test attempt could not load `tsx` because dependencies
  were absent. `npm install --no-package-lock --ignore-scripts` succeeded and
  reported 6 advisories (2 low, 4 moderate); no lockfile was created.
- `npm run test:space-news`: 12 passed, including both routes under changing
  forged headers, a simulated trusted loopback proxy chain, separate route
  budgets, 429/Retry-After and exact fixed-window reset.
- `npm run test:security-performance`: 7 passed including real app's default
  `trust proxy` setting. `npm run lint` passed.
- `npm test`: exit 0, 741 passed, 0 failed, 0 skipped. `npm run build`: exit 0,
  159 precache entries; large-chunk warning persists. `git diff --check` passed.
- Tests use local Express servers and simulated headers, not a real Vercel,
  Netlify or reverse-proxy deployment; no live production behavior was tested.

### Live NASA / AI verification preflight — 2026-11-12

- Outbound policy excludes the NASA and remote AI provider hosts, so no live
  provider calls or live-provider results are claimed in this workspace.
- Shell environment presence only: `NASA_API_KEY`, `NEXT_PUBLIC_NASA_API_KEY`,
  `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `ARENA_API_KEY`, `ARENA_BASE_URL` not
  set; `.env`, `.env.local` and `.env.production` absent. This does not inspect
  deployment configuration. No key values were displayed or recorded.
- Existing 741/741 results above are local regression results and are not live
  verification. No new source changes, tests or deployment were performed for
  this preflight. See API status report for the proposed verification scope.

### Authorized live smoke checks and diagnostic wording fix — 2026-11-12

- Page-fetch requests reached the production alias (production `f3d5e21`).
  NeoWs, EPIC and POWER returned plausible requested data; APOD and Mars returned
  explicit unavailable responses. Direct DEMO_KEY probes returned an APOD NASA
  logo for the historical request and a Mars page titled `No such app`.
  Page-fetch did not expose HTTP status for those direct responses; do not infer
  a precise Mars status. See `docs/API_STATUS_REPORT.md` for details.
- A single production deep diagnostics request reported OpenRouter HTTP 200,
  Gemini 503 primary and 404 final fallback, and Arena unconfigured. Diagnostics
  only checks HTTP success, not generated text; actual chat was not tested.
- Corrected misleading Gemini diagnostic hints and English/Sinhala/Tamil status
  copy in this branch. The initial full suite failed on an outdated UI copy
  assertion; updated the fixture/assertions to the corrected wording. Targeted
  diagnostics 19/19 and workspace suite passed. Final `npm test`: 742 passed,
  0 failed or skipped. `npm run lint` and `npm run build` passed; build reports
  large chunks and generated 159 precache entries. No production deployment was
  made, so live diagnostics still uses the previous code until separately deployed.

### Forge rate limiter follow-up — 2026-11-12

- `node --import tsx --test --test-force-exit scripts/test-forge-api.mjs`: 15
  passed, including spoofed forwarding headers on all four endpoints, independent
  budgets, simulated trusted loopback proxy chain, 429/Retry-After and reset at
  60 seconds. These are local tests with stubbed upstreams, not production tests.
- `npm run lint` passed. Full `npm test`: 745 passed, 0 failed, 0 skipped;
  `npm run build` exit 0, 159 precache entries, large-chunk warning persists.
  `git diff --check` passed.

### NASA Mars imagery exploration — 2026-11-12

- Production NASA Images archive search returned actual library metadata for one
  Curiosity query, including an Earth-based testing record. This does not test
  the newly added branch UI or prove all future queries and image URLs work.
- `npm run test:nasa` passed, including existing archive tests with malformed
  collection/total checks and new jsdom tests for source warning, rover search,
  paging, empty, outage, retry and rejection of non-NASA preview/record URLs.
- Full `npm test`: 746 passed, 0 failed or skipped. Lint passed in the full
  suite; `npm run build`: exit 0, 160 precache entries, large-chunk warning.
  Real browser/mobile layouts and actual image rendering were not tested.

### NASA archive validation / APOD outage navigation — 2026-11-12

- `scripts/test-nasa-archive.mjs`: 11 passed, including invalid and duplicate
  parameters rejected without an upstream call. `scripts/test-apod-unavailable-dom.mjs`:
  1 passed, covering selected-date external link, retry and unavailable copy.
- The NASA APOD 2024-01-01 historical link redirected to its matching NASA
  Science record in a point-in-time page-fetch; not all dates were checked.
- Full `npm test`: 748 passed, 0 failed or skipped; lint passed. `npm run build`
  exit 0 with 160 precache entries and the existing large-chunk warning.
  Real-device UI and the undeployed branch against live upstreams were not tested.

### APOD NASA Science fallback — 2026-11-12

- `scripts/test-apod-science.mjs`: 4 passed with stubbed NASA data: exact date,
  source/media handling, ambiguity, video, unsafe URL and failure rejection,
  single-route recovery/cache/client provenance and range rejection.
- `npm run test:apod` passed. Full `npm test`: 752 passed, 0 failed or skipped;
  `npm run build` exit 0, 160 precache entries, large-chunk warning persists.
  Lint is included in the full suite. `git diff --check` passed.
- NASA Science search and media JSON for two individual dates were inspected via
  page-fetch, but the new adapter was not executed against live NASA, deployed,
  or tested in a real browser/device. Tests use representative fixtures, not raw
  live HTTP payload captures. More dates, video days and credits need validation.

### APOD recheck following user-reported key update — 2026-11-12

- Production `/api/apod` for today and 2024-01-01 reported degraded NASA logo
  responses; Vercel listed production `f3d5e21`, which lacks this branch's fix.
  It is unknown whether the reported key change is in that deployed instance.
- Expanded `scripts/test-apod-science.mjs` to 6/6 passing with representative
  title/asset URL patterns observed on two dates and a stubbed legacy network
  failure recovery. These are fixture tests, not a live execution of the adapter.
- Previous full suite and build results (752 tests and build pass) predate these
  two additional test-only cases. `git diff --check` passed; no deploy was made.
