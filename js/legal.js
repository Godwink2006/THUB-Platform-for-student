(function () {
  "use strict";

  async function initLegalPage() {
    const backLink = document.getElementById("legalBackLink");
    const backLabel = document.getElementById("legalBackLabel");
    const schoolNameEl = document.getElementById("legalSchoolName");
    const supportEl = document.getElementById("legalSupportContact");
    const sigSchoolEl = document.getElementById("legalSigSchool");
    const sigDateEl = document.getElementById("legalSigDate");

    if (sigDateEl && !sigDateEl.textContent.trim()) {
      sigDateEl.textContent = new Date().toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
    }

    const params = new URLSearchParams(window.location.search);
    const fromParam = (params.get("from") || "").trim().toLowerCase();

    try {
      const runtimeCfg = window.getPlatformRuntimeConfig
        ? await window.getPlatformRuntimeConfig()
        : null;
      if (runtimeCfg) {
        const versionEl = document.getElementById("legalNoticeVersion");
        const maxUploadEl = document.getElementById("legalMaxUploadLabel");
        const supportSummary = [
          runtimeCfg.support_email,
          runtimeCfg.support_phone,
          runtimeCfg.support_hours,
        ]
          .filter(Boolean)
          .join(" · ");
        if (supportEl && supportSummary) {
          supportEl.textContent = supportSummary;
        }
        if (versionEl && runtimeCfg.legal_notice_version) {
          versionEl.textContent = `Beta Pilot · v${runtimeCfg.legal_notice_version}`;
        }
        if (maxUploadEl && runtimeCfg.default_max_upload_mb) {
          maxUploadEl.textContent = `${runtimeCfg.default_max_upload_mb} MB`;
        }
        if (typeof window.applyPlatformBrandingToDocument === "function") {
          window.applyPlatformBrandingToDocument(runtimeCfg.platform_name);
        } else {
          document.querySelectorAll("[data-platform-name]").forEach((el) => {
            el.textContent = runtimeCfg.platform_name || "T-HUB Platform";
          });
        }
      }

      const authCtx = await window.getAuthContext?.();
      if (authCtx?.user && authCtx?.profile) {
        if (backLink && backLabel) {
          if (fromParam === "settings" || authCtx.profile.role === "student") {
            backLink.href = "/html/settings.html";
            backLabel.textContent = "Back to Settings";
          }
        }

        const schoolId = authCtx.profile.school_id;
        if (schoolId && window.supabaseClient) {
          const { data: school } = await window.supabaseClient
            .from("schools")
            .select("school_name, email")
            .eq("id", schoolId)
            .maybeSingle();

          const schoolName = school?.school_name;
          if (schoolName) {
            if (schoolNameEl) schoolNameEl.textContent = schoolName;
            if (sigSchoolEl) sigSchoolEl.textContent = schoolName;
          }

          if (supportEl && !supportEl.textContent?.includes("@") && school?.email) {
            supportEl.textContent = school.email;
          }
        }
      }
    } catch (error) {
      console.warn("Could not resolve optional legal context:", error);
    }
  }

  document.addEventListener("DOMContentLoaded", initLegalPage);
})();
