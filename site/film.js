// The film on the landing page: a click lifts its block off the grid and turns it into a player.
// Written by hand; the port leaves it alone. Nothing of the film loads before the click.
(() => {
  const band = document.querySelector('.film');
  const box = document.querySelector('.film-box');
  const frame = box.querySelector('.film-frame');
  const video = box.querySelector('video');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let opener = null, lift = null;

  // Off until seen, like the page's other scenes.
  if (!still.matches && 'IntersectionObserver' in window) {
    band.classList.add('off');
    const io = new IntersectionObserver((seen) => {
      if (seen.some((e) => e.isIntersecting)) { band.classList.remove('off'); io.disconnect(); }
    }, { threshold: 0.4 });
    io.observe(band);
  }

  // Where the player starts: lying on the grid, exactly over what was clicked.
  const lying = () => {
    const a = opener.querySelector('.f-t').getBoundingClientRect(), b = frame.getBoundingClientRect();
    const x = a.left + a.width / 2 - b.left - b.width / 2;
    const y = a.top + a.height / 2 - b.top - b.height / 2;
    // A w by h face turned 45 degrees is (w + h) * cos 45 wide on screen.
    const size = a.width / ((b.width + b.height) * Math.SQRT1_2);
    return `translate(${x}px, ${y}px) rotateX(50deg) rotateZ(45deg) scale(${size})`;
  };
  const move = (back) => {
    if (still.matches) return Promise.resolve();
    const flat = 'translate(0px, 0px) rotateX(0deg) rotateZ(0deg) scale(1)';
    const steps = back ? [flat, lying()] : [lying(), flat];
    lift = frame.animate({ transform: steps }, { duration: back ? 420 : 760, easing: 'cubic-bezier(.3,.7,.1,1)', fill: back ? 'forwards' : 'none' });
    return lift.finished.catch(() => {});
  };

  const play = () => {
    box.classList.remove('failed');
    if (video.error || video.networkState === HTMLMediaElement.NETWORK_NO_SOURCE) video.load();
    video.play().catch(() => {}); // a failed load is handled below; a blocked play leaves the controls
  };
  const close = async () => {
    if (!box.open || box.classList.contains('closing')) return;
    video.pause();
    if (document.fullscreenElement === video) await document.exitFullscreen().catch(() => {});
    else if (video.webkitDisplayingFullscreen) video.webkitExitFullscreen(); // iPhone
    box.classList.add('closing');
    lift?.cancel();
    await move(true);
    box.close();
  };

  document.addEventListener('click', (e) => {
    const link = e.target.closest('[data-film-open]');
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey) return; // a new tab, as any link
    e.preventDefault();
    if (box.open) return;
    opener = link;
    box.showModal();
    play();
    move(false);
    link.classList.add('open');
  });
  box.addEventListener('click', (e) => { if (e.target === box || e.target.closest('.film-close')) close(); });
  box.addEventListener('cancel', (e) => { if (e.target === box) { e.preventDefault(); close(); } });
  box.addEventListener('close', () => {
    video.pause();
    lift?.cancel();
    box.classList.remove('closing');
    opener?.classList.remove('open');
    opener?.focus({ preventScroll: true }); // it was hidden, so the browser could not give focus back
  });
  box.querySelector('.film-retry').addEventListener('click', play);
  video.addEventListener('ended', close);
  // With <source>, a file that cannot load reports on the source, not on the video.
  const failed = () => { video.pause(); box.classList.add('failed'); };
  video.addEventListener('error', failed);
  video.querySelector('source').addEventListener('error', failed);
})();
