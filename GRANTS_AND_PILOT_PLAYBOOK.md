# Grants, Pilot Outreach & Stitch Loop Playbook

Ready-to-use copy and checklists for funding and launching **Crisis Mapping** with NGOs, municipalities, and humanitarian tech funders.

---

## 1. Ready-to-Paste Grant Pitch Summary (TEFConnect / NLnet / UNICEF Venture Fund)

**Project Name:** Crisis Mapping — Offline-First Civic Emergency Operations Platform  
**License:** MIT (Open Source / Digital Public Good)  
**SDGs:** SDG 11 (Sustainable Cities & Communities), SDG 13 (Climate Action)

### The Problem
During sudden-onset disasters (floods, wildfires, disease outbreaks, water/power failures), local municipalities and grassroots NGOs consistently abandon complex enterprise GIS tools and revert to fragmented WhatsApp groups and spreadsheets. This creates three costly failures:
1. **Unverified chaos & form fatigue:** Field workers lack time and bandwidth to fill rigid GIS forms.
2. **Duplicated aid & blind spots:** Without a shared **3W** (*Who does What, Where*) view, agencies overlap in some wards while leaving vulnerable communities unserved.
3. **Reporting & privacy bottlenecks:** Staff spend hours manually compiling ministerial **SitReps** and UN-mandated **SADD** (Sex, Age, Disability-Disaggregated) spreadsheets, while raw crowdsourced maps risk exposing citizen PII.

### Our Solution
Crisis Mapping is an open-source, lightweight Emergency Operations Centre (EOC) web and desktop platform that bridges WhatsApp/offline field reality with donor and government compliance:
- **WhatsApp / SMS Quick-Ingest ("Paste-to-Pin"):** Automatically parses unstructured field messages into structured, geolocated incident records.
- **Offline-First Sync Queue:** Works during power/network blackouts and auto-syncs when connectivity returns.
- **3W Coordination Matrix & Coverage Gap Alerts:** Highlights active incidents with zero responder units deployed.
- **1-Click Executive SitRep (PDF) & UN OCHA HXL CSV Export:** Automates donor and ministerial reporting with built-in SADD vulnerability tracking.
- **Privacy-by-Design ("Do No Harm"):** Role-based redaction strips citizen phone numbers/names and fuzzes sensitive conflict/displacement coordinates on public views.

### How We Will Use the Grant (Example Budget Breakdown)
- **40%** — Field pilot deployment & training with 1–2 local partners (e.g., Municipal Civil Protection Unit / local Red Cross chapter).
- **35%** — Production hardening (WhatsApp Cloud API webhook bot, SMS gateway integration, PostgreSQL high-availability, offline map tile caching).
- **15%** — Independent security, WCAG accessibility, and "Do No Harm" data-protection audit.
- **10%** — Open-source documentation, Digital Public Goods (DPG) certification, and community onboarding.

---

## 2. Where to Submit First

1. **Tony Elumelu Foundation (TEFConnect)** — `$5,000` seed grant (opens Jan 1): https://www.tefconnect.com/
2. **NLnet Foundation (Open Internet Stack / NGI)** — `€5,000–€50,000` rolling every 2 months: https://nlnet.nl/propose/
3. **Digital Public Goods (DPG) Registry** — Free UN-backed recognition: https://digitalpublicgoods.net/registry/
4. **UNDP Accelerator Lab Zimbabwe** — Local pilot & municipal bridge: https://www.undp.org/zimbabwe/accelerator-lab
5. **UNICEF Venture Fund** — Up to `$100,000` equity-free (requires registered startup + MIT open-source prototype): https://www.unicefinnovationfund.org/
6. **GSMA Mobile for Humanitarian Innovation** — `£100,000–£250,000`: https://www.gsma.com/solutions-and-impact/connectivity-for-good/mobile-for-development/mobile-for-humanitarian-innovation/
7. **Elrha Humanitarian Innovation Fund (HIF)** — Pilot to `£580,000+`: https://www.elrha.org/funding-opportunities/

---

## 3. Ready-to-Send 60-Day Free Pilot Outreach Email

**Subject:** Free 60-Day Pilot: Offline-First Crisis Mapping & 1-Click SitRep Tool for [Organization Name]

> Dear [Name / Disaster Management Coordinator],
>
> I am a local software engineer based in Zimbabwe building **Crisis Mapping**, an open-source Emergency Operations platform designed specifically for Civil Protection Units and humanitarian responders operating in low-connectivity environments.
>
> Instead of forcing field teams to abandon WhatsApp or spend hours writing manual Situation Reports, our tool lets coordinators:
> - **Paste a WhatsApp/SMS alert** and instantly pin it on a tactical map with severity, location, and SADD (women/children/elderly/PWD) counts;
> - **Log incidents offline** when networks drop, with automatic syncing once signal returns;
> - **Track 3W coordination (*Who is doing What, Where*)** and spot unserved gap zones immediately;
> - **Generate a 1-click Executive SitRep PDF & UN OCHA HXL CSV** while keeping citizen contact details protected under a **"Do No Harm"** privacy mode.
>
> I would love to offer **[Organization Name]** a **free 60-day pilot**—including setup and team onboarding—in exchange for your practical feedback and, if it proves valuable, a short Letter of Support as we apply for international open-source humanitarian grants.
>
> Could we schedule a quick 15-minute live demo this week?
>
> Warm regards,  
> **Maqhawe**  
> GitHub: https://github.com/Maqhawe06/Crisis-mapping

---

## 4. Recommended Goals for Google Labs Stitch Loop (`stitch.google.com/loop`)

Once your repo is pushed and deployed live (e.g., on Render), connect `Maqhawe06/Crisis-mapping` to **Stitch Loop** and configure these 3 high-impact outcome loops:

1. **Field Reporting Completion Loop:**  
   *"Monitor `/api/telemetry/outcomes` (`report_completion_rate_pct` and `avg_report_submit_ms`). Optimize `/report` mobile UX to achieve >85% completion rate and <45s average submission time."*
2. **Low-Bandwidth & Accessibility Loop:**  
   *"Continuously improve mobile 3G load performance, bundle size, and WCAG 2.1 AA contrast/keyboard accessibility across Dashboard, Tactical Map, and 3W Hub."*
3. **Reliability & Security Loop:**  
   *"Audit API input validation, dependency vulnerabilities (e.g., multer/react-scripts), and Do No Harm redaction coverage on public endpoints."*
