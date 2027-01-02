import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import styles from './BookCarousel.module.css';

export function CarouselSkeleton() {
  return <section className={'wrap ' + styles.section} aria-busy="true" aria-label="Đang tải sách">
    <div className={styles.placeholderTitle}/>
    <div className={'shelf ' + styles.track} aria-hidden="true">
      {[0,1,2,3].map(i => <div key={i} className={styles.placeholder}><div className="book-display"/></div>)}
    </div>
  </section>;
}

export default function BookCarousel({ title, description, href, link, children }) {
  const id = useId(), track = useRef(null), drag = useRef(null), motion = useRef(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const count = React.Children.count(children);

  function updateEdges() {
    const el = track.current;
    const max = el.scrollWidth - el.clientWidth;
    // Chromium can round a touch scroll one pixel away from an edge after a resize.
    if (max > 2 && !el.hasAttribute('data-moving')) {
      if (el.scrollLeft === 1) el.scrollLeft = 0;
      else if (max - el.scrollLeft === 1) el.scrollLeft = max;
    }
    const left = el.scrollLeft > 1, right = max - el.scrollLeft > 1;
    setEdges(old => old.left === left && old.right === right ? old : { left, right });
  }
  function stop() {
    if (motion.current) cancelAnimationFrame(motion.current.frame);
    motion.current = null;
    track.current?.removeAttribute('data-moving');
  }
  useLayoutEffect(() => {
    const el = track.current, cover = el.querySelector('.book-display');
    const resize = () => {
      stop();
      el.parentElement.style.setProperty('--center', cover.getBoundingClientRect().height / 2 + 'px');
      updateEdges();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    observer.observe(cover);
    return () => { observer.disconnect(); stop(); };
  }, [count]);

  function move(delta) {
    const el = track.current;
    if (el.children.length < 2 || el.scrollWidth <= el.clientWidth + 1) return;
    const step = el.children[1].getBoundingClientRect().left - el.children[0].getBoundingClientRect().left;
    const start = el.scrollLeft, index = Math.round((motion.current?.target ?? start) / step);
    const target = Math.max(0, Math.min(el.scrollWidth - el.clientWidth, (index + delta) * step));
    stop();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || Math.abs(start - target) < 1) {
      el.scrollLeft = target;
      return;
    }
    // Suspend native snapping only during a mouse drag or a timed step.
    el.dataset.moving = '';
    const began = performance.now();
    function tick(now) {
      const t = Math.max(0, (now - began) / 350);
      el.scrollLeft = t >= 1 ? target : start + (target - start) * t * t * (3 - 2 * t);
      if (t >= 1) stop();
      else motion.current.frame = requestAnimationFrame(tick);
    }
    motion.current = { target, frame: requestAnimationFrame(tick) };
  }
  function onKeyDown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const delta = { ArrowLeft: -1, ArrowRight: 1, Home: -count, End: count }[event.key];
    if (!delta || !(edges.left || edges.right)) return;
    event.preventDefault();
    move(delta);
  }
  function startDrag(event) {
    drag.current = null;
    stop();
    if (event.pointerType !== 'mouse' || event.button || !(edges.left || edges.right)) return;
    drag.current = { x: event.clientX, start: track.current.scrollLeft, pointer: event.pointerId };
  }
  function onDrag(event) {
    const d = drag.current, el = track.current;
    if (d?.pointer !== event.pointerId || !(event.buttons & 1)) return;
    const distance = d.x - event.clientX;
    if (!d.moved && Math.abs(distance) < 6) return;
    if (!d.moved) {
      el.setPointerCapture(event.pointerId);
      el.dataset.moving = '';
      d.moved = true;
    }
    el.scrollLeft = d.start + distance;
  }
  function endDrag(event) {
    const d = drag.current;
    if (!d?.moved || d.pointer !== event.pointerId) return;
    d.pointer = null;
    const el = track.current;
    const distance = el.scrollLeft - d.start;
    const width = el.firstElementChild.getBoundingClientRect().width;
    const nudge = Math.abs(distance) > 30 && Math.abs(distance) < width / 2;
    move(nudge ? Math.sign(distance) : 0);
  }
  function suppressDragClick(event) {
    if (!drag.current?.moved || !event.detail) return;
    event.preventDefault();
    event.stopPropagation();
  }

  return <section className={'wrap band ' + styles.section} aria-labelledby={id}>
    <div className={'section-heading ' + styles.heading}>
      <h2 id={id}>{title}</h2>
      <a href={href}>{link} →</a>
      {description && <p>{description}</p>}
    </div>
    <div className={styles.viewport} onKeyDown={onKeyDown}>
      <div className={'shelf ' + styles.track} ref={track} tabIndex={edges.left || edges.right ? 0 : undefined}
        role="group" aria-labelledby={id} aria-roledescription="Băng chuyền sách"
        onScroll={updateEdges} onWheel={stop} onDragStart={e => e.preventDefault()}
        onPointerDown={startDrag} onPointerMove={onDrag} onPointerUp={endDrag}
        onPointerCancel={endDrag} onClickCapture={suppressDragClick}>
        {children}
      </div>
      {edges.left && <button type="button" className={styles.previous} aria-label="Sách trước" onClick={() => move(-1)}>
        <ChevronLeft size={20} aria-hidden="true"/>
      </button>}
      {edges.right && <button type="button" className={styles.next} aria-label="Sách tiếp theo" onClick={() => move(1)}>
        <ChevronRight size={20} aria-hidden="true"/>
      </button>}
    </div>
  </section>;
}
