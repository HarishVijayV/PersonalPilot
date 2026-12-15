document
  .getElementById("retry")
  .addEventListener("click", () => window.personalPilotDesktop.retry());
document.getElementById("finish").addEventListener("click", async () => {
  const status = document.getElementById("status");
  try {
    const ok = await window.personalPilotDesktop.finishSignIn();
    if (!ok)
      status.textContent =
        "Approve the request in your browser first. Use Account → Sign in using browser to start again.";
  } catch {
    status.textContent =
      "Sign-in could not finish. Start again using the Account menu.";
  }
});
