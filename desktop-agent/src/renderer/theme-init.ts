(function initEasyToPrintAgentTheme() {
  try {
    const stored =
      localStorage.getItem('easytoprint_agent_theme') ||
      localStorage.getItem('printflow_agent_theme');
    const pref = stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system';
    const isDark =
      pref === 'dark' ||
      (pref === 'system' &&
        window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (isDark) {
      document.documentElement.classList.add('dark');
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      document.documentElement.setAttribute('data-theme', 'light');
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
})();
