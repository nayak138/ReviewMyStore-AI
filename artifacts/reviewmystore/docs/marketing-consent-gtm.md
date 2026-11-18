# Marketing consent and Meta Pixel rollout

## Status and evidence

The website now collects explicit marketing consent; it does not call `fbq`,
initialize a Pixel, or load Meta scripts. GTM remains the sole Meta integration.
These website changes do **not** reconfigure the published GTM container.

During investigation, published GTM-M25V6PXR had one active Meta template tag
(tag 18), consent hardcoded false, and the previous tag paused. Template
tmSimo-GTM-WebTemplate 2.0.9 translates false to `consent, revoke`.
Read-only browser diagnostics showed Meta's sole lock was `{consent: true}`,
with init and trackSingle PageView queued and no `/tr` request. No CSP
violations, duplicate library loads, or overwritten fbq object were observed.

## Privacy-notice inventory (checked November 18, 2026)

- Source inspection found one application cookie: `sidebar_state`, written by
  the authenticated dashboard when its sidebar is changed, with a seven-day
  lifetime. The marketing choice is stored in localStorage for up to 180 days;
  it is not a cookie.
- Session storage carries short-lived flow state for review sessions, QR
  attribution, checkout recovery, selected-place handoff, and team invitations.
  These are not marketing cookies.
- The public site loads GTM from Google and Google Fonts from Google. The
  application does not directly install Google Analytics or Meta Pixel code.
- Product-offer checkout can load Razorpay's payment script. Its cookie and
  browser-storage behavior was not tested; the privacy notice does not claim
  that Razorpay sets cookies.
- A fresh-browser check of `https://5-star.ai/privacy` observed the first-party
  `GAESA` hosting cookie, GTM and Google Fonts requests, and no Meta or analytics
  vendor request or vendor cookie before or after accepting marketing cookies.
  Replit's serving infrastructure sets `GAESA` for request routing; the app
  cannot read or change it.
- The published-container inspection recorded above found one active Meta
  template tag with consent hardcoded false and an older tag paused. The
  November 18 browser check is consistent with no Meta request, but it does not
  independently inspect the current GTM workspace or guarantee future tag
  behavior. Recheck the published container before claiming Meta is active or
  inactive beyond the observed session.
- Marketing consent updates `ad_storage`, `ad_user_data`, and
  `ad_personalization`, but deliberately leaves `analytics_storage` untouched.
  Only accepted consent emits `marketing_page_view` on approved marketing
  routes; existing `page_view` events remain separate GTM signals.

## Website contract

- Before GTM loads, Google ad_storage, ad_user_data and ad_personalization
  default to denied. Unrelated analytics_storage is not modified.
- Choices are versioned in localStorage, expire after 180 days, and are read
  only after hydration. Invalid or unavailable storage defaults to no consent.
- `marketing_consent_update`: `marketing_consent` is `granted` or `denied`.
  A Google consent update is queued immediately before this event.
- `marketing_page_view`: emitted only with accepted consent on approved
  marketing routes, with `marketing_consent: granted`, actual `page_location`,
  `page_path`, and `page_title`.
- One initial view is emitted after restoring accepted consent, or when the
  visitor first accepts. Later actual path changes emit one each; query/hash
  changes do not. No pre-consent browsing history is replayed.
- Excluded routes produce no marketing views and set effective marketing
  consent to denied for that route without deleting the saved choice.
- Footer Cookie preferences supports withdrawal. Other open tabs synchronize
  changes. Storage failure is disclosed; the choice then lasts for that visit.
- Existing `page_view` dataLayer signals remain for unrelated GTM consumers.
  They MUST NOT also trigger the Meta PageView tag.

## Required GTM workspace changes

Do this in a draft and test in Preview. Do not publish automatically.

1. Keep Pixel ID **1928590278520182** and the old tag paused.
2. Add Data Layer Variable v2 `DLV - Marketing Consent` for
   `marketing_consent` (default `denied`). Add variables for `page_location`,
   `page_path`, and `page_title` if needed for Preview diagnostics.
3. Add a Custom JavaScript variable `Marketing consent granted`:

   ```javascript
   function () {
     return {{DLV - Marketing Consent}} === 'granted';
   }
   ```

   This boolean is the template's **Consent Granted (GDPR)** input. Do not use
   the string `"granted"` directly as a boolean and do not hardcode true.

4. On the existing active Meta PageView tag:
   - Standard event: **PageView**, not a custom event.
   - Consent Granted input: the boolean variable above.
   - **Disable History Event Tracking** enabled (disablePushState true).
     Automatic Meta history tracking must not duplicate the app's events.
   - Firing option: **Once per event**, not once per page.
   - Remove DOM Ready, History Change, old `page_view`, and broad custom-event
     triggers from this PageView tag only. Preserve conversion tags and their
     business events. Do not reactivate the old paused tag.
5. Give the PageView tag exactly one Custom Event trigger:
   - Event name equals `marketing_page_view`.
   - `DLV - Marketing Consent` equals `granted`.
   - Page Hostname matches `^5-star\.ai$` (include www only if actually served).
   - Page Path matches:

     ```text
     ^/$|^/(about|contactus|resources|privacy|terms|product-offer)/?$|^/blog(/[^/]+)?/?$
     ```

   Retain any appropriate additional consent checks; do not bypass them.

6. Create a consent-withdrawal tag in GTM (not in React), Custom HTML:

   ```html
   <script>
   if (typeof window.fbq === 'function') {
     window.fbq('consent', 'revoke');
   }
   </script>
   ```

   Trigger: Custom Event `marketing_consent_update` where DLV - Marketing
   Consent equals `denied`. No route filter: it must also revoke on transitions
   to excluded routes. It must not create fbq, init a Pixel, or track an event.
   Do not require granted consent for this withdrawal tag.
7. Audit any other Meta/conversion tags for the same consent input and appropriate
   consent checks. Keep their event names and business triggers unchanged; they
   must not grant consent or send Meta data when the visitor has denied it.
   Leave unrelated non-Meta integrations intact.

## Verification before publishing

- New context/no choice: banner shown, ad consent denied, no Meta initialization
  or PageView; no `marketing_page_view` event.
- Reject then refresh: choice remembered, no marketing PageViews.
- Accept on `/product-offer`: one marketing event; Meta getState includes the
  configured Pixel; verify an actual facebook.com/tr request with that ID,
  ev=PageView, and dl=https://5-star.ai/product-offer.
- Refresh with accepted consent: exactly one PageView, not DOM Ready plus custom.
- Navigate home/product, back/forward: one PageView per actual path change.
- Query/hash-only changes: no extra marketing PageView.
- Review, /r redirects, and dashboard routes: no marketing PageViews, including
  direct loads with previously saved consent.
- Withdraw via footer: denied update and Meta revoke; no further PageViews until
  a new explicit acceptance. Test withdrawal in a second tab too.
- Check declined-to-accepted and accepted-to-declined choices in GTM Preview,
  keyboard operation, mobile layout, and blocked storage.
- Do not claim Meta tracking works until a real `/tr` request is observed.
- The website and GTM changes must be coordinated. Before rollout, the existing
  hardcoded false continues blocking Meta; after rollout, no old trigger may
  bypass the new consent-aware event.
