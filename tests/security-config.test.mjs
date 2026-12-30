import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("vercel.json and _headers define matching baseline security headers and enforced CSP", async () => {
  const vercelRaw = await readFile(path.join(projectRoot, "vercel.json"), "utf8");
  const cfHeadersRaw = await readFile(path.join(projectRoot, "_headers"), "utf8");

  const vercelConfig = JSON.parse(vercelRaw);
  assert.ok(Array.isArray(vercelConfig.headers), "vercel.json defines headers");

  const globalRule = vercelConfig.headers.find((rule) => rule.source === "/(.*)");
  assert.ok(globalRule, "global /(.*) header rule exists in vercel.json");

  const swRule = vercelConfig.headers.find(
    (rule) => rule.source === "/service-worker.js",
  );
  assert.ok(swRule, "/service-worker.js cache rule exists in vercel.json");
  const swCache = swRule.headers.find(
    (header) => header.key.toLowerCase() === "cache-control",
  );
  assert.equal(swCache?.value, "no-cache, no-store, must-revalidate");

  const headerMap = Object.fromEntries(
    globalRule.headers.map((header) => [header.key, header.value]),
  );

  assert.equal(headerMap["X-Content-Type-Options"], "nosniff");
  assert.equal(headerMap["X-Frame-Options"], "DENY");
  assert.equal(headerMap["Referrer-Policy"], "strict-origin-when-cross-origin");
  assert.equal(
    headerMap["Permissions-Policy"],
    "camera=(), microphone=(), geolocation=(), payment=()",
  );
  assert.equal(
    headerMap["Strict-Transport-Security"],
    "max-age=31536000; includeSubDomains",
  );

  assert.equal(headerMap["Content-Security-Policy-Report-Only"], undefined);
  const csp = headerMap["Content-Security-Policy"];
  assert.ok(csp, "enforced Content-Security-Policy header is configured");
  assert.doesNotMatch(
    csp,
    /script-src[^;]*'unsafe-inline'/,
    "script-src never allows 'unsafe-inline'",
  );
  for (const requiredDirective of [
    "default-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "https://cdn.jsdelivr.net",
    "https://cdnjs.cloudflare.com",
    "https://fonts.googleapis.com",
    "https://fonts.gstatic.com",
    "https://*.supabase.co",
    "wss://*.supabase.co",
  ]) {
    assert.ok(
      csp.includes(requiredDirective),
      `CSP includes ${requiredDirective}`,
    );
  }

  for (const [key, value] of Object.entries(headerMap)) {
    assert.ok(
      cfHeadersRaw.includes(`${key}: ${value}`),
      `_headers stays in sync with vercel.json for ${key}`,
    );
  }
  assert.ok(
    cfHeadersRaw.includes("/service-worker.js") &&
      cfHeadersRaw.includes("Cache-Control: no-cache, no-store, must-revalidate"),
  );
});

test(".assetsignore, Dependabot, and GitHub CI workflow are present and exclude repo metadata", async () => {
  const assetsIgnore = await readFile(
    path.join(projectRoot, ".assetsignore"),
    "utf8",
  );
  const dependabot = await readFile(
    path.join(projectRoot, ".github", "dependabot.yml"),
    "utf8",
  );
  const ci = await readFile(
    path.join(projectRoot, ".github", "workflows", "ci.yml"),
    "utf8",
  );

  assert.match(assetsIgnore, /^\.github\/$/m);
  assert.match(assetsIgnore, /^supabase\/$/m);
  assert.match(assetsIgnore, /^tests\/$/m);
  assert.match(assetsIgnore, /^vercel\.json$/m);

  assert.match(dependabot, /package-ecosystem:\s*"npm"/);
  assert.match(dependabot, /package-ecosystem:\s*"github-actions"/);

  assert.match(ci, /Check JavaScript syntax/);
  assert.match(ci, /tests\/smoke\.test\.mjs/);
  assert.match(ci, /tests\/security-config\.test\.mjs/);
  assert.match(ci, /tests\/student-report-snapshot\.test\.mjs/);
  assert.match(ci, /tests\/historical-records\.test\.mjs/);
  assert.match(ci, /tests\/logout-push-cleanup\.test\.mjs/);
});

test("HTML pages and JS templates contain no inline scripts or inline event handler attributes", async () => {
  const htmlFiles = [
    path.join(projectRoot, "index.html"),
    ...(await readdir(path.join(projectRoot, "html")))
      .filter((name) => name.endsWith(".html"))
      .map((name) => path.join(projectRoot, "html", name)),
  ];

  const htmlInlineHandlerRe =
    /<[^>]*\s+on(?:abort|blur|change|click|dblclick|error|focus|input|keydown|keypress|keyup|load|mousedown|mouseup|mouseover|reset|select|submit|touchstart)\s*=/is;
  const inlineScriptTagRe = /<script(?![^>]*\bsrc=)[^>]*>/i;
  const jsUrlRe = /href\s*=\s*["']\s*javascript:/i;

  for (const filePath of htmlFiles) {
    const content = await readFile(filePath, "utf8");
    const rel = path.relative(projectRoot, filePath);
    assert.doesNotMatch(content, htmlInlineHandlerRe, `${rel} avoids inline on* attributes`);
    assert.doesNotMatch(content, inlineScriptTagRe, `${rel} avoids inline <script> blocks`);
    assert.doesNotMatch(content, jsUrlRe, `${rel} avoids javascript: URLs`);
  }

  const jsFiles = (await readdir(path.join(projectRoot, "js")))
    .filter((name) => name.endsWith(".js"))
    .map((name) => path.join(projectRoot, "js", name));

  const templateInlineHandlerRe =
    /\bon(?:blur|change|click|dblclick|error|focus|input|keydown|keypress|keyup|load|mousedown|mouseup|reset|select|submit)\s*=\s*["']/i;

  for (const filePath of jsFiles) {
    const content = await readFile(filePath, "utf8");
    const rel = path.relative(projectRoot, filePath);
    assert.doesNotMatch(
      content,
      templateInlineHandlerRe,
      `${rel} avoids inline on* attributes in HTML templates`,
    );
    assert.doesNotMatch(
      content,
      inlineScriptTagRe,
      `${rel} avoids injecting inline <script> tags`,
    );
    assert.doesNotMatch(content, jsUrlRe, `${rel} avoids javascript: URLs`);
  }
});

test("CSP-safe UI delegation handlers handle navigation, passwords, negative input, and images", async () => {
  const vm = await import("node:vm");
  const utilsSource = await readFile(path.join(projectRoot, "js", "utils.js"), "utf8");

  const listeners = new Map();
  class ElementMock {
    constructor(attrs = {}, dataset = {}) {
      this.attrs = { ...attrs };
      this.dataset = { ...dataset };
    }
    hasAttribute(name) {
      return (
        name in this.attrs ||
        name
          .replace(/^data-/, "")
          .replace(/-([a-z])/g, (_, c) => c.toUpperCase()) in this.dataset
      );
    }
    getAttribute(name) {
      return this.attrs[name];
    }
    setAttribute(name, val) {
      this.attrs[name] = val;
    }
    removeAttribute(name) {
      delete this.attrs[name];
      const camel = name
        .replace(/^data-/, "")
        .replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      delete this.dataset[camel];
    }
    closest(selector) {
      const selectors = selector.split(",").map((s) => s.trim().slice(1, -1));
      for (const attr of selectors) {
        if (this.hasAttribute(attr)) return this;
      }
      return null;
    }
  }
  class InputElementMock extends ElementMock {}
  class ImageElementMock extends ElementMock {
    constructor(attrs = {}, dataset = {}, nextSibling = null) {
      super(attrs, dataset);
      this.hidden = false;
      this.src = "";
      this.nextElementSibling = nextSibling;
    }
  }

  const pwdInput = new InputElementMock();
  pwdInput.type = "password";

  const ctx = {
    Element: ElementMock,
    HTMLInputElement: InputElementMock,
    HTMLImageElement: ImageElementMock,
    document: {
      referrer: "https://student.thub.com/html/settings.html",
      addEventListener(type, fn) {
        listeners.set(type, [...(listeners.get(type) || []), fn]);
      },
      getElementById(id) {
        return id === "pwd" ? pwdInput : null;
      },
    },
    window: {
      DEFAULT_PROFILE_AVATAR: "data:image/svg+xml;utf8,avatar",
      location: { href: "" },
      printed: false,
      print() {
        this.printed = true;
      },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(
    utilsSource.slice(utilsSource.indexOf("(function installCspSafeUiHandlers()")),
    ctx,
  );

  const clickHandlers = listeners.get("click") || [];
  const navBtn = new ElementMock({ "data-nav": "settings.html" }, { nav: "settings.html" });
  clickHandlers.forEach((fn) => fn({ target: navBtn }));
  assert.equal(ctx.window.location.href, "settings.html");

  const refBtn = new ElementMock(
    { "data-nav-referrer": "settings.html", "data-nav-fallback": "dashboard.html" },
    { navReferrer: "settings.html", navFallback: "dashboard.html" },
  );
  clickHandlers.forEach((fn) => fn({ target: refBtn }));
  assert.equal(ctx.window.location.href, "settings.html");

  ctx.window.location.href = "unchanged.html";
  const evilBtn = new ElementMock({ "data-nav": "javascript:alert(1)" }, { nav: "javascript:alert(1)" });
  clickHandlers.forEach((fn) => fn({ target: evilBtn }));
  assert.equal(ctx.window.location.href, "unchanged.html");

  const pwdBtn = new ElementMock(
    { "data-toggle-password": "pwd", "aria-pressed": "false" },
    { togglePassword: "pwd" },
  );
  clickHandlers.forEach((fn) => fn({ target: pwdBtn }));
  assert.equal(pwdInput.type, "text");
  assert.equal(pwdBtn.getAttribute("aria-pressed"), "true");

  const printBtn = new ElementMock({ "data-print-page": "true" }, { printPage: "true" });
  clickHandlers.forEach((fn) => fn({ target: printBtn }));
  assert.equal(ctx.window.printed, true);

  const numInput = new InputElementMock({ "data-no-negative": "true" });
  numInput.value = "-42";
  (listeners.get("input") || []).forEach((fn) => fn({ target: numInput }));
  assert.equal(numInput.value, "");

  const errHandlers = listeners.get("error") || [];
  const avatarImg = new ImageElementMock({ "data-fallback-avatar": "true" });
  errHandlers.forEach((fn) => fn({ target: avatarImg }));
  assert.equal(avatarImg.src, "data:image/svg+xml;utf8,avatar");

  const fallbackNext = { hidden: true };
  const hiddenImg = new ImageElementMock({ "data-hide-show-next": "true" }, {}, fallbackNext);
  errHandlers.forEach((fn) => fn({ target: hiddenImg }));
  assert.equal(hiddenImg.hidden, true);
  assert.equal(fallbackNext.hidden, false);

  const fallbackImg = new ImageElementMock(
    { "data-fallback-src": "/icons/school-avatar-default.svg" },
    { fallbackSrc: "/icons/school-avatar-default.svg" },
  );
  errHandlers.forEach((fn) => fn({ target: fallbackImg }));
  assert.equal(fallbackImg.src, "/icons/school-avatar-default.svg");
});

test("public pilot school beta agreement & privacy page is accessible without sign-in and linked", async () => {
  const [legalHtml, legalCss, legalJs, indexHtml, settingsJs, utilsJs] = await Promise.all([
    readFile(path.join(projectRoot, "html/legal.html"), "utf8"),
    readFile(path.join(projectRoot, "css/legal.css"), "utf8"),
    readFile(path.join(projectRoot, "js/legal.js"), "utf8"),
    readFile(path.join(projectRoot, "index.html"), "utf8"),
    readFile(path.join(projectRoot, "js/settings.js"), "utf8"),
    readFile(path.join(projectRoot, "js/utils.js"), "utf8"),
  ]);

  assert.match(legalHtml, /Pilot School Beta Agreement/i);
  assert.match(legalHtml, /data-print-page="true"/);
  assert.match(legalHtml, /<script[^>]+src="\/js\/utils\.js"/);
  assert.match(legalHtml, /<script[^>]+src="\/js\/legal\.js"/);
  assert.match(legalCss, /\.lg-sheet/);
  assert.match(legalJs, /getAuthContext/);

  assert.match(indexHtml, /href="\/html\/legal\.html"/);
  assert.match(settingsJs, /href="legal\.html\?from=settings"/);

  assert.match(utilsJs, /function isLegalPage\(/);
  assert.match(utilsJs, /function isPublicPage\(/);
  assert.match(utilsJs, /if \(isPublicPage\(\)\) return true;/);
});

test("supabase client disables verbose console output outside debug localhost", async () => {
  const supabaseSource = await readFile(path.join(projectRoot, "js", "supabase.js"), "utf8");
  assert.match(supabaseSource, /isLocalDevelopmentHost/);
  assert.match(supabaseSource, /console\[method\]\s*=\s*\(\)\s*=>\s*\{\}/);
  assert.match(supabaseSource, /SUPABASE_REQUEST_TIMEOUT/);
});
