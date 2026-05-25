# SEO Audit Findings — YourCompany Landing Page
**Agent:** SEO Audit Agent (8e0dbfa8)  
**Branch:** perf/abc-9-performance-seo  
**Source:** cc18bb07 workspace / index.html  
**Date:** 2026-04-16

---

## Summary

The "Performance & SEO Polish" commit (1db590b) established a solid on-page SEO foundation. Title, description, canonical, robots, Open Graph, and basic structured data are all present. However, four gaps remain that will measurably limit search and social visibility:

| Priority | Finding | Impact |
|---|---|---|
| P1 | og:image + twitter:image missing | Social previews render imageless |
| P1 | FAQPage schema absent | FAQ rich results not eligible |
| P2 | H1 keyword gap | No category-level search term in primary heading |
| P2 | Organization schema incomplete | Reduced Knowledge Panel signals |
| P3 | Meta description below optimal length (118 chars vs 150–160 target) | Higher risk of Google rewriting snippet |

---

## What Is Working

- **Title tag** `YourCompany — Build Smarter, Launch Faster` — 42 chars, below 50–60 optimal range; brand + value prop present but ~8–18 chars of capacity unused (opportunity to add category keyword)
- **Meta description** — 118 chars, below the 150–160 optimal range; includes CTA ("Start building smarter today") — consider expanding to ~150 chars
- **Canonical** `https://yourcompany.com/` — self-referencing, correct
- **Meta robots** `index, follow` — explicit crawl permission
- **Open Graph** — og:type, og:title, og:description, og:url, og:site_name, og:locale all present
- **Twitter Card** — `summary_large_image` card type declared
- **Heading hierarchy** — H1 → H2 → H3 is correct, no skipped levels, single H1
- **Structured data** — Organization schema present (baseline)
- **robots.txt** — `Allow: /` with Sitemap pointer; no blocked paths
- **sitemap.xml** — Homepage included, changefreq weekly, priority 1.0
- **Semantic HTML** — `<article>` on blog posts, `<details>/<summary>` on FAQ, `aria-label` on star ratings and nav toggle, `aria-hidden` on decorative icons
- **Font loading** — Non-blocking preload with `media="print"` / `onload` pattern; `preconnect` for Google Fonts

---

## Gaps & Recommendations

### P1 — Missing Social Share Images

**Finding:** `og:image` and `twitter:image` are absent. The Twitter Card type `summary_large_image` requires an image URL or Twitter ignores the card entirely and renders a text-only link preview.

**Recommendation:** Add to `<head>`:
```html
<meta property="og:image" content="https://yourcompany.com/og-cover.png" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta name="twitter:image" content="https://yourcompany.com/og-cover.png" />
<meta name="twitter:site" content="@yourcompany" />
```
Minimum image: 1200×630px. Use brand colors (indigo on white), tagline + logo.

---

### P1 — FAQPage Structured Data Missing

**Finding:** The FAQ section (`#faq`) uses semantic `<details>/<summary>` markup but has no `FAQPage` JSON-LD schema. Google can surface FAQ rich results (expandable Q&A in SERPs) but only when the schema is present.

**Recommendation:** Add after the existing Organization JSON-LD:
```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "FAQPage",
  "mainEntity": [
    {
      "@type": "Question",
      "name": "What is this platform about?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "It helps you build and manage your business online efficiently. From website creation to analytics and team collaboration, everything is in one place."
      }
    },
    {
      "@type": "Question",
      "name": "Can I cancel anytime?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "Yes, you can cancel your subscription at any time. No questions asked, no hidden fees."
      }
    },
    {
      "@type": "Question",
      "name": "Do you offer support?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "We offer 24/7 support for all plans. Our team is always ready to help you succeed."
      }
    }
  ]
}
</script>
```

---

### P2 — H1 Contains No Category-Level Keyword

**Finding:** H1 is `Build Smarter, Launch Faster` — a brand slogan. It is not crawlable as a category signal (e.g., "online business platform", "website builder", "SaaS platform"). Google weighs H1 heavily for topical relevance.

**Recommendation:** Embed the primary keyword phrase in the H1 or in a sub-heading immediately below it. Options (pick whichever matches actual product category):

- `Build Smarter, Launch Faster — The Online Business Platform`
- Keep H1 as-is; add a visually-prominent H2 as the first content element: `"The all-in-one platform to build and grow your online business"`

The current paragraph below the H1 (`"The all-in-one platform to design, develop, and grow your business online"`) is doing partial work here but has lower weight than heading tags.

---

### P2 — Organization Schema Incomplete

**Finding:** The existing Organization schema has only `name`, `url`, `description`. Missing properties reduce eligibility for Google Knowledge Panel and brand entity disambiguation.

**Recommendation:** Expand to:
```json
{
  "@context": "https://schema.org",
  "@type": "Organization",
  "name": "YourCompany",
  "url": "https://yourcompany.com",
  "description": "The all-in-one platform to design, develop, and grow your business online.",
  "logo": {
    "@type": "ImageObject",
    "url": "https://yourcompany.com/logo.png"
  },
  "sameAs": [
    "https://twitter.com/yourcompany",
    "https://linkedin.com/company/yourcompany"
  ],
  "contactPoint": {
    "@type": "ContactPoint",
    "contactType": "customer support",
    "availableLanguage": "English"
  }
}
```

---

### P3 — AggregateRating Schema for Testimonials (Opportunity)

**Finding:** Two 5-star testimonials are present in HTML with visual star SVGs and `aria-label="5 star rating"`. Adding `AggregateRating` schema could enable star display in SERPs for branded searches.

**Note:** Google requires this to reflect a genuine rating aggregate. Add only when real review data is available.

---

### P3 — Sitemap Limited to Homepage

**Finding:** `sitemap.xml` lists only `/`. When blog article pages are built out as separate URLs, they should be added to the sitemap. Currently the blog section is in-page only.

**Recommendation:** No immediate action needed for single-page layout. Revisit when blog posts become individual pages.

---

## Technical Signals (Pass)

| Signal | Status | Notes |
|---|---|---|
| Viewport meta | Pass | `width=device-width, initial-scale=1.0` |
| `lang` attribute | Pass | `<html lang="en">` |
| HTTPS enforced | Pass | Canonical uses https:// |
| Robots.txt | Pass | Accessible, no disallows |
| Sitemap.xml | Pass | Valid XML, homepage listed |
| Font non-blocking | Pass | `media="print"` / `onload` pattern |
| Image alt text | N/A | No `<img>` tags; all visuals are SVG/CSS |
| Inline CSS minimal | Pass | Only scroll-behavior + keyframe animation |
| JS non-render-blocking | Pass | Single inline script for mobile menu toggle |

---

## Keyword Signal Summary

| Element | Current Value | Keyword Signal |
|---|---|---|
| Title | "YourCompany — Build Smarter, Launch Faster" | Brand + slogan; no category keyword |
| Meta description | "all-in-one platform…design, develop, and grow your business online" | Moderate — "business online" is a weak match |
| H1 | "Build Smarter, Launch Faster" | Slogan only |
| H2 (Features) | "Everything you need" | No keyword signal |
| H2 (Pricing) | "Simple, transparent pricing" | "pricing" is keyword signal |
| H2 (Testimonials) | "What our customers say" | No keyword signal |
| H2 (FAQ) | "Frequently asked questions" | "frequently asked questions" is a keyword signal |

**Observation:** Once "YourCompany" is replaced with the real product name, the title tag keyword opportunity should be revisited with an actual primary keyword research pass.

---

## Prioritized Action List

1. **Add og:image + twitter:image** — 1 hour effort, immediate social share improvement
2. **Add FAQPage JSON-LD** — 30 min effort, enables SERP rich result
3. **Add keyword phrase to H1 or first H2** — copy edit, 15 min effort
4. **Expand title tag to 50–60 chars** — rewrite to include category keyword while resolving og:image (item 1 rewrite); current 42 chars leaves signal capacity unused
5. **Expand Organization schema** — 30 min effort, brand entity signals
6. **Expand meta description to ~150 chars** — copy edit, 10 min effort; reduces risk of Google rewriting the snippet
7. **Add SoftwareApplication schema** (when product details finalized) — enables app-specific rich results
8. **Add AggregateRating schema** (when real review data available)
