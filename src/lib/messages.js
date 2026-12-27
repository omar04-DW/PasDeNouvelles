// Follow-up messages. The extension only prepares the text: the user reads it,
// edits it and sends it from their own mailbox.

import { daysBetween, formatLong } from "./dates.js";

export const TEMPLATES = {
  first: "Première relance",
  second: "Deuxième relance",
  interview: "Après un entretien",
  short: "Message court (LinkedIn)",
};

export function templateFor(state) {
  if (state.status === "interview") return "interview";
  return state.followUps > 0 ? "second" : "first";
}

// "de Orange" is wrong in French, "d'Orange" is right. A silent h cannot be
// told from an aspirated one without a dictionary, so h keeps "de".
const of = (name) => (/^[aeiouyàâäéèêëîïôöûü]/i.test(name) ? `d’${name}` : `de ${name}`);

export function buildMessage(kind, app, state, settings, now = Date.now()) {
  const name = [settings.firstName, settings.lastName].filter(Boolean).join(" ");
  const hello = app.contactName ? `Bonjour ${app.contactName},` : "Bonjour,";
  const role = `«\u00a0${app.title}\u00a0»`;
  const where = app.company ? ` au sein ${of(app.company)}` : "";
  const sent = state.appliedAt ? ` le ${formatLong(state.appliedAt)}` : "";
  const waited = state.appliedAt ? daysBetween(state.appliedAt, now) : 0;
  const signature = ["Cordialement,", name, settings.phone].filter(Boolean).join("\n");
  const subject = {
    first: `Candidature ${app.title} : suivi`,
    second: `Candidature ${app.title} : toujours intéressé par le poste`,
    interview: `Suite à notre entretien : ${app.title}`,
    short: "",
  }[kind];

  const body = {
    first: [
      hello,
      `Je vous ai adressé ma candidature pour le poste ${role}${where}${sent}. Je me permets de revenir vers vous pour savoir si vous avez pu en prendre connaissance.`,
      "Ce poste m’intéresse toujours et je reste disponible pour un échange, par téléphone ou en visioconférence. Je peux aussi vous transmettre tout document utile.",
      signature,
    ],
    second: [
      hello,
      `Je reviens vers vous au sujet de ma candidature pour le poste ${role}${where}${waited > 1 ? `, envoyée il y a ${waited} jours` : ""}.`,
      "Le recrutement est-il toujours en cours ? Même si la réponse est négative, un court retour m’aiderait à organiser mes recherches.",
      signature,
    ],
    interview: [
      hello,
      `Merci pour le temps que vous m’avez accordé lors de notre entretien pour le poste ${role}. Cet échange a confirmé mon intérêt pour vos missions.`,
      "Avez-vous une idée de la date à laquelle vous pourrez me faire un retour ? Je reste disponible si vous avez besoin d’une précision.",
      signature,
    ],
    short: [
      `${hello.replace(/,$/, "")}, j’ai postulé au poste ${role}${where}${sent}. Le recrutement est-il toujours en cours ? Je reste disponible pour en parler. Merci d’avance${name ? `, ${name}` : ""}`,
    ],
  }[kind];
  return { subject, body: body.join("\n\n") };
}

export function mailto(email, subject, body) {
  // RFC 6068 wants CRLF line breaks, percent-encoded.
  const encode = (text) => encodeURIComponent(text.replace(/\r?\n/g, "\r\n"));
  return `mailto:${encodeURIComponent(email).replace("%40", "@")}?subject=${encode(subject)}&body=${encode(body)}`;
}
