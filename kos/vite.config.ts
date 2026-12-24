import { defineConfig } from "vite";
import { resolve } from "path";

const root = import.meta.dirname;

export default defineConfig({
  // GitHub Pages sert un site de projet sous /<repo>/ : le workflow de déploiement fixe KOS_BASE.
  base: process.env.KOS_BASE ?? "/",
  build: {
    rollupOptions: {
      input: {
        index: resolve(root, "index.html"),
        forge: resolve(root, "forge.html"),
        master: resolve(root, "master.html"),
        overlay: resolve(root, "overlay.html"),
        module: resolve(root, "module.html"),
        obs: resolve(root, "obs.html"),
        voir: resolve(root, "voir.html"),
        compte: resolve(root, "compte.html"),
        protocoles: resolve(root, "protocoles.html"),
        recompenses: resolve(root, "recompenses.html"),
        rejoindre: resolve(root, "rejoindre.html"),
        disposition: resolve(root, "disposition.html"),
        knet: resolve(root, "knet.html"),
        cockpit: resolve(root, "cockpit.html"),
        net: resolve(root, "net.html"),
        agent: resolve(root, "agent.html"),
        directives: resolve(root, "directives.html"),
        console: resolve(root, "console.html"),
        instance: resolve(root, "instance.html"),
        instances: resolve(root, "instances.html"),
        player: resolve(root, "player.html"),
        login: resolve(root, "login.html"),
        relog: resolve(root, "relog.html"),
        room: resolve(root, "room.html"),
        watch: resolve(root, "watch.html"),
        controle: resolve(root, "controle.html"),
        desk: resolve(root, "desk.html"),
        bureau: resolve(root, "bureau.html"),
        atelier: resolve(root, "atelier.html"),
        barre: resolve(root, "barre.html"),
        barreDock: resolve(root, "barre-dock.html"),
        credits: resolve(root, "credits.html"),
        defense: resolve(root, "defense.html"),
        defenseFault: resolve(root, "defense-fault.html"),
        notifs: resolve(root, "notifs.html"),
        kashiroTerminal: resolve(root, "kashiro-terminal.html"),
        terminalOverlay: resolve(root, "modules/terminal/overlay.html"),
        pokemmoOverlay: resolve(root, "modules/pokemmo/overlay.html"),
        pokemmoPlayer: resolve(root, "modules/pokemmo/player.html"),
      },
    },
  },
});
