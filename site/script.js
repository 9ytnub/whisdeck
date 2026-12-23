// Two small courtesies: the constellation drifts and lights up, and the conversation arrives as you read.
// Nothing here is needed to read the page.
(() => {
  const morning = document.querySelector(".map");
  const tint = () => document.documentElement.classList.toggle("morning-sky", morning.getBoundingClientRect().top < innerHeight / 2);
  addEventListener("scroll", tint, { passive: true });
  addEventListener("resize", tint);
  tint();

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const sky = document.querySelector(".constellation");
  if (!sky) return;

  const people = [...sky.querySelectorAll(".p")].map((el, i) => {
    const [, x, y] = el.getAttribute("transform").match(/translate\(([\d.]+) ([\d.]+)\)/);
    return { el, id: el.dataset.id, x: +x, y: +y, dx: 0, dy: 0, i };
  });
  const byId = new Map(people.map((p) => [p.id, p]));
  const ties = [...sky.querySelectorAll(".ties line")].map((el) => ({
    el, a: el.dataset.a, b: el.dataset.b, x1: +el.getAttribute("x1"), y1: +el.getAttribute("y1"), x2: +el.getAttribute("x2"), y2: +el.getAttribute("y2"),
  }));

  function light(p) {
    const near = new Set();
    for (const t of ties) {
      const on = !!p && (t.a === p.id || t.b === p.id);
      t.el.classList.toggle("lit", on);
      if (on) near.add(t.a === p.id ? t.b : t.a);
    }
    sky.style.setProperty("--lit", p ? p.el.style.getPropertyValue("--c") : "");
    for (const q of people) q.el.classList.toggle("near", near.has(q.id));
  }
  for (const p of people) {
    p.el.addEventListener("pointerenter", () => light(p));
    p.el.addEventListener("pointerleave", () => light(people.find((q) => q.el === document.activeElement)));
    p.el.addEventListener("focus", () => light(p));
    p.el.addEventListener("blur", () => light());
  }

  // Each person wanders a few units on a slow loop of their own; "you" stays put.
  let seen = true, frame = 0;
  function drift(time) {
    frame = 0;
    for (const p of people) {
      const t = time / 1000;
      p.dx = 5 * Math.sin((t * 6.283) / (23 + (p.i % 5) * 4) + p.i);
      p.dy = 5 * Math.cos((t * 6.283) / (29 + (p.i % 7) * 3) + p.i * 2);
      p.el.setAttribute("transform", `translate(${(p.x + p.dx).toFixed(2)} ${(p.y + p.dy).toFixed(2)})`);
    }
    for (const t of ties) {
      const a = byId.get(t.a), b = byId.get(t.b);
      if (a) { t.el.setAttribute("x1", (t.x1 + a.dx).toFixed(2)); t.el.setAttribute("y1", (t.y1 + a.dy).toFixed(2)); }
      if (b) { t.el.setAttribute("x2", (t.x2 + b.dx).toFixed(2)); t.el.setAttribute("y2", (t.y2 + b.dy).toFixed(2)); }
    }
    play();
  }
  function play() { if (!frame && seen && !still.matches) frame = requestAnimationFrame(drift); }
  new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; play(); }).observe(sky);
  still.addEventListener("change", play);

  // Only turns still below the window wait; anything already in sight is left alone.
  if (still.matches) return;
  const arrive = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting || e.boundingClientRect.top < 0) { e.target.classList.remove("wait"); arrive.unobserve(e.target); }
  }, { rootMargin: "0px 0px -12% 0px" });
  for (const turn of document.querySelectorAll(".chat > li")) {
    if (turn.getBoundingClientRect().top > innerHeight) { turn.classList.add("wait"); arrive.observe(turn); }
  }
})();
