/** Wait for the Electron compositor and finite transitions before recording a hidden window. */
module.exports = async function captureApprovalWindow(window) {
  await window.webContents.executeJavaScript(`(async () => {
    const paint = () => new Promise(resolve => requestAnimationFrame(resolve));
    await document.fonts.ready;
    await paint();
    const motion = document.getAnimations().filter(animation =>
      animation.playState === "running" && animation.effect?.getComputedTiming().endTime <= 500);
    await Promise.race([Promise.allSettled(motion.map(animation => animation.finished)),
      new Promise(resolve => setTimeout(resolve, 600))]);
    await paint();
    await paint();
  })()`);
  return (await window.webContents.capturePage()).toPNG();
};
