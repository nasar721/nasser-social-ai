# NASSER Islamic Content Hub

The first integrated dataset is `ModatherAli/open-azkar`:
- `1_athkar.json`: categorized daily adhkar.
- `2_quraan_ad3yah.json`: Quranic supplications.
- `3_sunnah_ad3yah.json`: Sunnah supplications.
- `4_ruqiya.json`: ruqyah texts.
- `6_allah_names.json`: names of Allah.

The source repository declares **CC0 1.0** in its LICENSE. The app downloads these JSON files from raw GitHub, normalizes supported structures, removes duplicate texts, and caches the merged data in this browser's local storage. The upstream repository is not modified.

## Safety and publishing
- Importing the library never publishes content.
- Users may copy an item or convert it into an editable draft.
- Publishing remains a separate user-approved action.
- Dataset text and attributions are supplied as-is. The integration does not independently authenticate every hadith, virtue, or attribution; review references and religious accuracy before publication.
- If the source is unavailable, the last successfully cached library remains available on that device.
- Other repositories with unclear or incomplete content licensing are not copied in this phase.

## Offline and privacy
The first successful source sync is required to cache the data. The cache is device/browser-local and is not uploaded to Supabase.

The interface displays a separate name heading for Allah-name entries while retaining their accompanying description as the body text. Local-storage write failures are surfaced to the user rather than silently reported as a durable cache.
