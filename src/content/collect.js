// Runs once in the page, only after the user clicks the extension icon.
// It reads and returns raw material. All parsing happens in lib/extract.js,
// outside the page, where it can be tested and where the page cannot interfere.

(() => {
  const MAX_TEXT = 60_000;
  const host = location.hostname.replace(/^www\./, "");

  // Structured data (JSON-LD) is preferred. These selectors are a fallback for
  // sites that do not publish it or that hide it once the user is signed in.
  const SITES = [
    {
      match: /(^|\.)linkedin\.com$/,
      title: ".job-details-jobs-unified-top-card__job-title, .top-card-layout__title, .jobs-unified-top-card__job-title",
      company: ".job-details-jobs-unified-top-card__company-name, .topcard__org-name-link, .jobs-unified-top-card__company-name",
      location: ".topcard__flavor--bullet",
      text: ".jobs-description__content, .show-more-less-html__markup, #job-details",
    },
    {
      match: /(^|\.)indeed\.(com|fr)$/,
      title: "[data-testid='jobsearch-JobInfoHeader-title'], .jobsearch-JobInfoHeader-title",
      company: "[data-testid='inlineHeader-companyName'], [data-company-name='true']",
      location: "[data-testid='inlineHeader-companyLocation'], [data-testid='job-location']",
      text: "#jobDescriptionText",
    },
    {
      match: /(^|\.)welcometothejungle\.com$/,
      title: "[data-testid='job-metadata-block'] h2, h1",
      company: "[data-testid='job-metadata-block'] a[href*='/companies/']",
      text: "[data-testid='job-section-description'], main",
    },
    {
      match: /(^|\.)hellowork\.com$/,
      title: "[data-cy='jobTitle'], h1 span",
      company: "h1 a, [data-cy='companyName']",
      text: "main",
    },
    {
      match: /(^|\.)francetravail\.fr$/,
      title: "[data-cy='intituleOffre']",
      company: "[data-cy='nom-etablissement']",
      location: "[data-cy='lieuTravail_entete']",
      contract: "[data-cy='synthese-contrat']",
      salary: "[data-cy='salaire']",
      text: ".offer-detail-column, [data-cy='descriptif']",
    },
    { match: /(^|\.)apec\.fr$/, title: "h1", company: ".card-offer__company", text: ".details-post, main" },
  ];

  // Some sites draw the offer inside a web component. Its content is not part of
  // the document, so each open shadow root has to be searched too.
  const roots = [document];
  for (const root of roots) {
    for (const node of root.querySelectorAll("*")) {
      if (node.shadowRoot && roots.length < 200) roots.push(node.shadowRoot);
    }
  }

  // Hidden elements are skipped: the first h1 is often the title of a closed dialog.
  const textOf = (node) => (node.checkVisibility() ? node.innerText ?? "" : "").trim();
  const read = (selector) => {
    if (!selector) return "";
    for (const root of roots) {
      for (const node of root.querySelectorAll(selector)) {
        const text = textOf(node);
        if (text) return text.slice(0, MAX_TEXT);
      }
    }
    return "";
  };
  const pageText = () => {
    const visible = textOf(document.querySelector("main, [role='main'], article") ?? document.body) || textOf(document.body);
    const components = roots.slice(1).flatMap((root) => [...root.children].map(textOf)).filter(Boolean);
    return [visible, ...components].join("\n").slice(0, MAX_TEXT);
  };
  const meta = (name) => document.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.content?.slice(0, 1000) ?? "";
  const site = SITES.find(({ match }) => match.test(host));

  return {
    url: location.href,
    host,
    pageTitle: document.title.slice(0, 500),
    lang: document.documentElement.lang,
    jsonLd: [...document.querySelectorAll('script[type="application/ld+json"]')]
      .slice(0, 20)
      .map((node) => node.textContent)
      .filter((text) => text.length < 500_000),
    site: site ? Object.fromEntries(["title", "company", "location", "contract", "salary", "text"].map((key) => [key, read(site[key])])) : null,
    heading: read("h1"),
    ogTitle: meta("og:title"),
    ogSite: meta("og:site_name"),
    selection: String(getSelection() ?? "").slice(0, MAX_TEXT),
    text: pageText(),
  };
})();
