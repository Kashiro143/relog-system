import { appUrl } from "../appUrl";

// « Mon player » faisait doublon avec le Tableau de bord (module et bouton
// panique) : l'ancienne adresse, peut-être gardée en dock OBS, y renvoie.
const target = new URL(appUrl("master.html"), location.href);
if (new URLSearchParams(location.search).has("cockpit")) target.searchParams.set("cockpit", "1");
location.replace(target.href);
