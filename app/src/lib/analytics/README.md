# Barzmarket Analytics

GA4 wiring for `G-JGCKFL0NLG`. The `<Script>` tags in `app/src/app/layout.tsx`
load gtag; everything below this line is custom on top of that.

Public API: `import { trackEvent, getAttributionData } from '@/lib/analytics'`.

## Custom events

| Event | Trigger | Params |
| --- | --- | --- |
| `market_viewed` | 15s on a market detail page | `market_id`, `market_question` |
| `wallet_connect_initiated` | Click on `.wallet-adapter-button` | — |
| `wallet_connect_completed` | `useWallet().connected` flips to true | `wallet_address` (truncated `xxxx…xxxx`) |
| `bet_placed` | `useSwap` returns a tx hash | `market_id`, `side`, `side_index`, `amount_usd`, `odds` |
| `referral_link_clicked` | Inbound visit carries `?ref=CODE` | `ref_code`, `landing_path` |
| `market_share_clicked` | `CopyLinkButton` clicked on a market | `market_id`, `share_method` |
| `engaged_session` | 30s active time + ≥1 scroll or click | `active_ms` |
| `deep_engagement` | 2min active time | `active_ms` |

Active time excludes hidden tabs and idle (>30s without input). UTM params and
`referrer` from `getAttributionData()` are auto-attached to every event.

PII: wallet addresses are truncated to first-4 + last-4 (`9xQs…F2eK`). Do not
add raw addresses, emails, or signed messages to event params.

## UTM tagging convention for marketing links

Format: `https://barzmarket.io/?utm_source=<channel>&utm_medium=<format>&utm_campaign=<slug>`

- `utm_source` — channel: `twitter`, `farcaster`, `discord`, `newsletter`, `direct`
- `utm_medium` — format: `reply`, `post`, `dm`, `bio`, `thread`, `email`
- `utm_campaign` — `<topic>_<MMMDD>`, lowercase snake_case, e.g. `iceman_may15`
- `utm_term` *(optional)* — paid keyword
- `utm_content` *(optional)* — A/B variant id, e.g. `headline_a`

Example: `https://barzmarket.io/?utm_source=twitter&utm_medium=reply&utm_campaign=iceman_may15`

Combine with the existing `?ref=` system freely:
`https://barzmarket.io/?ref=ABC123&utm_source=twitter&utm_medium=post&utm_campaign=iceman_may15`

UTMs are captured on first visit only and persisted to `sessionStorage` under
`barz_attribution_v1` (privacy: cleared when the tab closes). Subsequent
navigations within the session reuse the captured values.

## Testing in GA4 DebugView

1. Install the [GA Debugger Chrome extension] and toggle it ON, *or* append
   `?debug_mode=1` to the URL you visit.
2. Open GA4 → Admin → DebugView. Pick the current device.
3. Walk the flows:
   - Visit `/?utm_source=test&utm_medium=manual&utm_campaign=debug_check` and
     confirm UTM params show up under each event's parameters.
   - Wait 15s on `/market/<id>` → expect `market_viewed`.
   - Click "Connect Wallet" → expect `wallet_connect_initiated`; finish
     connecting → expect `wallet_connect_completed` with truncated address.
   - Place a $1 bet → expect `bet_placed`.
   - Click the share/copy button → expect `market_share_clicked`.
   - Visit `/?ref=ABC123` → expect `referral_link_clicked`.
   - Scroll/click then idle 30s → expect `engaged_session`; stay 2min →
     `deep_engagement`.
4. Inspect each event in DebugView — `utm_source`, `utm_medium`, etc. should
   appear as parameters even on events fired several pages after landing.

[GA Debugger Chrome extension]: https://chromewebstore.google.com/detail/google-analytics-debugger/jnkmfdileelhofjcijamephohjechhna
