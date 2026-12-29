(async () => {
  const photo = document.getElementById("settingsSchoolPhoto");
  const showFallback = () => {
    if (photo) photo.style.visibility = "visible";
  };
  try {
    const pageKey = "thubStudentPageCache:v1:settings-school";
    const sessions = Object.keys(localStorage).filter((key) => {
      if (!key.startsWith("sb-") || !key.endsWith("-auth-token")) return false;
      return true;
    });
    const currentUserId = sessions
      .map((key) => {
        try {
          return JSON.parse(localStorage.getItem(key) || "null")?.user?.id || "";
        } catch {
          return "";
        }
      })
      .find(Boolean);
    if (!currentUserId) {
      showFallback();
      return;
    }

    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("thub-student-app-cache", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onupgradeneeded = () => request.transaction.abort();
    });
    const lastUserRecord = await new Promise((resolve, reject) => {
      const request = db
        .transaction("entries", "readonly")
        .objectStore("entries")
        .get(`${pageKey}:last-user`);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const cachedUserId = lastUserRecord?.value;
    if (cachedUserId !== currentUserId) {
      db.close();
      showFallback();
      return;
    }
    const cacheKey = `${pageKey}:${cachedUserId}`;
    const cachedRecord = await new Promise((resolve, reject) => {
      const request = db
        .transaction("entries", "readonly")
        .objectStore("entries")
        .get(cacheKey);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    const cached = JSON.parse(cachedRecord?.value || "null");
    const school = cached?.userId === cachedUserId ? cached.data : null;
    if (!school) {
      showFallback();
      return;
    }
    const schoolNameEl = document.getElementById("settingsSchoolName");
    if (schoolNameEl) schoolNameEl.textContent = school.schoolName || "My School";
    const motto = document.getElementById("settingsSchoolMotto");
    if (motto) {
      motto.textContent = school.schoolMotto || "";
      motto.hidden = !school.schoolMotto;
    }
    if (photo) {
      photo.addEventListener("load", showFallback, { once: true });
      photo.addEventListener(
        "error",
        () => {
          photo.src = "/icons/school-avatar-default.svg";
          showFallback();
        },
        { once: true },
      );
      photo.src = school.logoUrl || "/icons/school-avatar-default.svg";
      photo.alt = `${school.schoolName || "School"} photo`;
      photo.dataset.hydrated = "true";
    }
  } catch {
    showFallback();
  }
})();
