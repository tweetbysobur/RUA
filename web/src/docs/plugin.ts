/** Writes the docs pages under /docs when the site is built, and serves them in `vite dev`. */
import { readFileSync } from "node:fs";
import type { Plugin } from "vite";
import { fill, imageName, read, site } from "./render.ts";

export const docs: Plugin = {
  name: "docs",
  enforce: "post",
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      const path = (req.url ?? "").split("?")[0]!;
      if (!/^\/docs(\/|$)/.test(path)) return next();
      try {
        const { pages, images } = site();
        const picture = images.find((i) => `/${imageName(i)}` === path);
        if (picture) return void res.setHeader("Content-Type", "image/jpeg").end(read(picture));
        const page = pages.find((p) => `/${p.out}` === `${path.replace(/\/$/, "")}/index.html`);
        if (!page) return next();
        const template = readFileSync(new URL("../../docs.html", import.meta.url), "utf8");
        res.setHeader("Content-Type", "text/html").end(await server.transformIndexHtml(path, fill(template, page)));
      } catch (err) {
        next(err);
      }
    });
  },
  generateBundle(_, bundle) {
    const template = bundle["docs.html"];
    if (template?.type !== "asset") throw new Error("docs.html was not built");
    const { pages, images } = site();
    for (const page of pages) this.emitFile({ type: "asset", fileName: page.out, source: fill(String(template.source), page) });
    for (const image of images) this.emitFile({ type: "asset", fileName: imageName(image), source: read(image) });
    delete bundle["docs.html"];
  },
};
