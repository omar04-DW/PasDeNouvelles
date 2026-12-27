import { bySource, ghosts, kaplanMeier, medianDelay, MIN_ANSWERS, MIN_APPLICATIONS, observations, silenceAt, wilson } from "../lib/stats.js";
import { h, plural, s } from "../ui/dom.js";
import { emptyState } from "./due.js";

const percent = (value) => `${Math.round(value * 100)} %`;

const figure = (label, value, note) => h("div", { class: "card pad figure" }, h("p", { class: "muted small" }, label), h("p", { class: "value" }, value), h("p", { class: "muted small" }, note));

/** Cumulative chance of an answer, drawn as steps: the estimate only moves when an answer arrived. */
function answerChart(curve) {
  const W = 720;
  const H = 304;
  const box = { left: 48, right: 16, top: 16, bottom: 40 };
  const last = Math.max(14, curve.horizon);
  const x = (t) => box.left + (t / last) * (W - box.left - box.right);
  const y = (p) => H - box.bottom - p * (H - box.top - box.bottom);
  const { steps } = curve;
  const ends = steps.map((step, index) => steps[index + 1]?.t ?? last);
  const path = (read) => steps.map((step, index) => `${index ? "L" : "M"}${x(step.t)} ${y(1 - read(step))}H${x(ends[index])}`).join("");
  const lower = [...steps].reverse().map((step, index) => `L${x(ends[steps.length - 1 - index])} ${y(1 - step.high)}H${x(step.t)}`).join("");
  const every = last > 56 ? 14 : 7;
  const ticks = Array.from({ length: Math.floor(last / every) + 1 }, (_, index) => index * every);
  const label = `Après 14 jours, ${percent(1 - silenceAt(curve, 14))} des candidatures ont une réponse`;
  return s("svg", { class: "chart", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": label },
    [0, 0.25, 0.5, 0.75, 1].map((p) => [
      s("line", { class: "grid", x1: box.left, x2: W - box.right, y1: y(p), y2: y(p) }),
      s("text", { class: "axis", x: box.left - 8, y: y(p) + 4, "text-anchor": "end" }, percent(p))]),
    ticks.map((t) => s("text", { class: "axis", x: x(t), y: H - box.bottom + 20, "text-anchor": "middle" }, t === 0 ? "envoi" : `${t} j`)),
    s("path", { class: "band", d: `${path((step) => step.low)}${lower}Z` }),
    s("path", { class: "curve", d: path((step) => step.s) }));
}

export function statsView({ apps, settings, now }) {
  if (!apps.length) return emptyState();
  const data = observations(apps, settings, now);
  const curve = kaplanMeier(data);
  const interviews = data.filter(({ app }) => app.events.some((event) => event.type === "interview" || event.type === "offer")).length;
  const range = (count) => {
    const { low, high } = wilson(count, data.length);
    return data.length ? `entre ${percent(low)} et ${percent(high)} à long terme` : "aucune candidature envoyée";
  };
  const median = medianDelay(curve);
  const enough = curve.total >= MIN_APPLICATIONS && curve.answers >= MIN_ANSWERS;
  const silent = ghosts(data);
  const sources = bySource(data);
  return h("div", { class: "stack-24" },
    h("h1", null, "Statistiques"),
    h("div", { class: "figures" },
      figure("Candidatures envoyées", String(data.length), `${data.length - curve.answers} sans réponse à ce jour`),
      figure("Réponses", String(curve.answers), range(curve.answers)),
      figure("Entretiens", String(interviews), range(interviews)),
      figure("Délai médian de réponse", median === null ? "Inconnu" : plural(median, "jour"), median === null ? "moins de la moitié ont répondu" : "silences en cours pris en compte")),
    h("div", { class: "split" },
      h("section", { class: "card pad stack-16" },
        h("div", null, h("h2", null, "Quand les réponses arrivent"), h("p", { class: "muted small" }, "Part des candidatures ayant reçu une réponse, selon le temps écoulé")),
        enough ? answerChart(curve) : h("p", { class: "muted" }, `La courbe apparaît à partir de ${MIN_APPLICATIONS} candidatures envoyées et ${MIN_ANSWERS} réponses. Avant, elle serait trompeuse.`),
        enough && h("p", { class: "muted small" }, "La zone grise montre l’incertitude (95 %). Plus tu postules, plus elle se resserre.")),
      h("section", { class: "card pad stack-16" }, h("h2", null, "Réponses par site"),
        sources.length ? h("ul", { class: "sources" }, sources.map((source) => h("li", null,
          h("div", { class: "row spread" }, h("span", null, source.label), h("span", { class: "muted small" }, `${source.answers} sur ${source.sent}`)),
          h("progress", { max: 1, value: source.rate, "aria-label": `${source.label} : ${percent(source.rate)}` })))) : h("p", { class: "muted" }, "Aucune candidature envoyée"))),
    h("section", { class: "card pad stack-16" },
      h("div", null, h("h2", null, "Entreprises silencieuses"), h("p", { class: "muted small" }, "Aucune réponse depuis au moins 21 jours, d’après ton seul historique")),
      silent.length ? h("ul", { class: "silent" }, silent.map((company) => h("li", { class: "row spread" }, h("span", null, company.label), h("span", { class: "muted small" }, `${plural(company.sent, "candidature")}, ${plural(company.longest, "jour")} d’attente`)))) : h("p", { class: "muted" }, "Aucune pour l’instant")));
}
