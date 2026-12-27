// Sample data to try the extension. Every company and person is fictional.
// Dates are relative to today, so the screens always look alive.

import { addDays } from "./dates.js";
import { createApp } from "./model.js";
import { analyzeOffer } from "./scam.js";
import { findSkills } from "./skills.js";

const SOC = `Au sein du SOC, vous participez à la surveillance de notre système d'information.

Vos missions
- Qualifier les alertes remontées par le SIEM (Splunk) et l'EDR
- Participer à la réponse à incident et rédiger les rapports
- Automatiser des tâches en Python et PowerShell

Votre profil
Vous préparez un diplôme Bac+4 ou Bac+5 en cybersécurité. Vous connaissez Linux, TCP/IP et le référentiel MITRE ATT&CK. Un niveau d'anglais technique est attendu.

Alternance de 24 mois à partir de septembre 2027.`;

const ADMIN = `Rattaché au responsable infrastructure, vous contribuez à l'administration de notre parc.

Vos missions
- Administrer Windows Server, Active Directory et les GPO
- Suivre les sauvegardes Veeam et la supervision Zabbix
- Traiter les tickets de niveau 2 dans GLPI

Votre profil
Bac+3 à Bac+5 en systèmes et réseaux. VMware, VLAN et PowerShell sont un plus.

Contrat d'apprentissage, 12 à 24 mois.`;

const PENTEST = `Vous rejoignez une équipe de huit consultants en sécurité offensive.

Vos missions
- Réaliser des tests d'intrusion web sous supervision (Burp Suite, OWASP)
- Rédiger les rapports et présenter les recommandations
- Contribuer aux outils internes en Python, versionnés avec Git

Votre profil
Vous pratiquez Kali Linux et les plateformes d'entraînement. Rigueur et qualité rédactionnelle.`;

const SCAM = `Assistant informatique à domicile, débutant accepté, sans expérience.

Gagnez jusqu'à 350 € par jour depuis votre domicile. Embauche immédiate sans entretien.
Contactez notre responsable sur WhatsApp au +00 0 00 00 00 00.
Merci d'envoyer votre RIB et une copie de votre carte d'identité pour préparer le contrat.
Une caution de 90 € est demandée pour l'envoi du matériel.`;

const SCHOOL = `Notre école recherche, pour l'une de ses entreprises partenaires, un technicien informatique en alternance.

Intégrez notre formation Bachelor Systèmes et Réseaux, formation 100 % financée et rémunérée.
Nos équipes vous proposent un accompagnement dans votre recherche d'entreprise.`;

// title, company, location, source, text, then [event, days ago] pairs
const ROWS = [
  ["Analyste SOC en alternance", "Novalys Sécurité", "Paris", "LinkedIn", SOC, ["applied", 13]],
  ["Alternant administrateur systèmes", "Groupe Terramond", "Nanterre", "HelloWork", ADMIN, ["applied", 27], ["followup", 14]],
  ["Consultant pentest junior en alternance", "Kerberis", "Paris", "Welcome to the Jungle", PENTEST, ["applied", 24], ["interview", 9]],
  ["Technicien réseau en apprentissage", "Mairie de Valmeuse", "Valmeuse", "France Travail", ADMIN, ["applied", 5]],
  ["Alternance ingénieur DevSecOps", "Pixelane", "Lyon", "Welcome to the Jungle", SOC, ["applied", 3]],
  ["Alternant cybersécurité GRC", "Banque Orvaine", "La Défense", "LinkedIn", SOC, ["applied", 31], ["interview", 17], ["offer", 4]],
  ["Administrateur Linux en alternance", "Hébergis", "Lille", "Indeed", ADMIN, ["applied", 44], ["followup", 32], ["followup", 19]],
  ["Assistant informatique à domicile", "Global Work Services", "Télétravail", "Indeed", SCAM],
  ["Technicien informatique en alternance", "Campus Digitalia", "Paris", "HelloWork", SCHOOL],
  ["Alternant analyste CERT", "Énergie Boréale", "Saint-Denis", "Apec", SOC],
  ["Alternant support et sécurité", "Clinique des Tilleuls", "Versailles", "Indeed", ADMIN, ["applied", 52], ["rejected", 41]],
  ["Ingénieur sécurité cloud en alternance", "Nimbeo", "Paris", "LinkedIn", SOC, ["applied", 49], ["rejected", 43]],
  ["Alternance audit de sécurité", "Cabinet Ferrand", "Paris", "LinkedIn", PENTEST, ["applied", 58], ["followup", 46], ["ghosted", 20]],
  ["Alternant réseau et télécom", "Telvia", "Issy-les-Moulineaux", "Apec", ADMIN, ["applied", 47], ["interview", 35], ["rejected", 28]],
  ["Technicien systèmes en alternance", "Logistra", "Cergy", "Indeed", ADMIN, ["applied", 61], ["followup", 50], ["ghosted", 22]],
  ["Alternant SOC niveau 1", "Sentivia", "Rennes", "Welcome to the Jungle", SOC, ["applied", 40], ["interview", 33], ["rejected", 24]],
  ["Développeur sécurité en alternance", "Codalis", "Nantes", "Welcome to the Jungle", PENTEST, ["applied", 36], ["reply", 31], ["rejected", 21]],
  ["Alternance administrateur réseau", "Groupe Terramond", "Nanterre", "HelloWork", ADMIN, ["applied", 66], ["ghosted", 30]],
  ["Alternant sécurité opérationnelle", "Assurances Mirecourt", "Le Mans", "LinkedIn", SOC, ["applied", 55], ["rejected", 34]],
  ["Alternant gestion des identités", "Novalys Sécurité", "Paris", "LinkedIn", SOC, ["applied", 70], ["rejected", 57]],
];

export function demoData(now = Date.now()) {
  const texts = {};
  const apps = ROWS.map(([title, company, location, source, text, ...history], index) => {
    const events = history.map(([type, ago]) => ({ type, at: addDays(now, -ago) }));
    const createdAt = events[0]?.at ?? addDays(now, -(index % 4));
    const app = createApp({
      title, company, location, source, createdAt, demo: true,
      contract: /alternan|apprentissage/i.test(title) ? "Alternance" : "",
      contactName: company === "Novalys Sécurité" ? "Camille Roussel" : "",
      contactEmail: company === "Novalys Sécurité" ? "recrutement@novalys.example" : "",
      scam: analyzeOffer(text),
      skills: findSkills(text),
      events: [{ type: "saved", at: createdAt }, ...events],
    }, now);
    texts[app.id] = text;
    return app;
  });
  return { apps, texts };
}
