'use strict';

// Keep navigation outside the article: headings in the live editor are saved as document content.
(() => {
    const main = document.getElementById('main');
    const nav = document.getElementById('outline');
    const toggle = document.getElementById('outlineToggle');
    const panel = document.getElementById('outlinePanel');
    const list = document.getElementById('outlineList');
    const counter = document.getElementById('outlineCount');
    const selector = 'h1,h2,h3';
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let headings = [], names = [], offsets = [], active = -1;
    let article, frame, needsIndex = true, needsMeasure = true;

    const position = document.getElementById('outlinePosition');
    let hoverTimer, drag = null, suppressClick = false;
    let travel = 0;
    let destination = null;

    function schedule() {
        if (!frame) frame = requestAnimationFrame(update);
    }
    function measureSoon() {
        needsMeasure = true;
        schedule();
    }
    const resize = new ResizeObserver(measureSoon);
    resize.observe(main);

    function setOpen(open) {
        clearTimeout(hoverTimer);
        toggle.setAttribute('aria-expanded', String(open));
        if (open) {
            panel.hidden = false;
            panel.showPopover();
            positionPanel();
            revealActive();
        } else {
            if (panel.matches(':popover-open')) panel.hidePopover();
            panel.hidden = true;
        }
    }
    function positionPanel() {
        if (panel.hidden) return;
        const anchor = nav.getBoundingClientRect();
        panel.style.left = Math.max(4, anchor.left - panel.offsetWidth) + 'px';
        panel.style.top = Math.max(4, Math.min(anchor.top + (anchor.height - panel.offsetHeight) / 2, innerHeight - panel.offsetHeight - 4)) + 'px';
    }
    function revealActive() {
        const item = list.children[active];
        if (!item || panel.hidden) return;
        const delta = item.getBoundingClientRect().top - list.getBoundingClientRect().top;
        if (delta < 0) list.scrollTop += delta;
        else if (delta + item.offsetHeight > list.clientHeight) list.scrollTop += delta + item.offsetHeight - list.clientHeight;
    }
    function indexHeadings() {
        const nextArticle = main.querySelector('.document > article');
        if (nextArticle !== article) {
            if (article) resize.unobserve(article);
            endDrag();
            article = nextArticle;
            if (article) resize.observe(article);
            setOpen(false);
        }
        const next = Array.from(article?.querySelectorAll(selector) || [])
            .filter(h => h.textContent.trim() && !h.closest('[role="dialog"],.inline-print'));
        const titles = next.map(h => h.textContent.trim());
        if (next.length === headings.length && next.every((h,i) => h === headings[i] && titles[i] === names[i])) return;
        headings = next;
        names = titles;
        active = -1;
        nav.hidden = headings.length < 2;
        const previousFocus = list.contains(document.activeElement) ? document.activeElement.dataset.index : null;
        list.replaceChildren(...headings.map((h, i) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.index = i;
            button.dataset.level = h.tagName.slice(1);
            button.textContent = titles[i];
            button.title = titles[i];
            return button;
        }));
        if (nav.hidden) setOpen(false);
        else if (previousFocus !== null) (list.children[previousFocus] || toggle).focus({preventScroll:true});
    }

    function update() {
        frame = 0;
        if (needsIndex) indexHeadings();
        needsIndex = false;
        if (nav.hidden) return;
        if (needsMeasure) {
            const origin = main.getBoundingClientRect().top - main.scrollTop;
            offsets = headings.map(h => h.getBoundingClientRect().top - origin);
            needsMeasure = false;
            const view = main.getBoundingClientRect();
            const center = view.top + view.height / 2 - nav.offsetParent.getBoundingClientRect().top;
            nav.style.setProperty('--rail-center',center + 'px');
            travel = Math.max(0, nav.clientHeight - toggle.offsetHeight);
            positionPanel();
        }
        const max = Math.max(0, main.scrollHeight - main.clientHeight);
        nav.style.setProperty('--thumb-y', ((max ? main.scrollTop / max : 0) * travel) + 'px');
        const marker = main.scrollTop + main.clientHeight * 0.25;
        let lo = 0, hi = offsets.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (offsets[mid] <= marker) lo = mid + 1;
            else hi = mid;
        }
        const atEnd = max > 0 && main.scrollTop >= max - 1;
        const index = atEnd ? headings.length - 1 : Math.max(0, lo - 1);
        if (index !== active) {
            list.children[active]?.removeAttribute('aria-current');
            active = index;
            list.children[active].setAttribute('aria-current','location');
            counter.textContent = (active + 1) + ' / ' + headings.length;
            position.textContent = names[active];
            revealActive();
        }

    }

    new MutationObserver(records => {
        // A regular paragraph edit may move headings. Only rebuild their names when necessary.
        for (const r of records) {
            if (r.target.nodeType === 3 ? r.target.parentElement?.closest(selector) : r.target.closest(selector)) needsIndex = true;
            if (r.type === 'childList' && [...r.addedNodes,...r.removedNodes].some(node =>
                node.nodeType === 1 && (node.matches('article,h1,h2,h3') || node.querySelector('article,h1,h2,h3')))) needsIndex = true;
        }
        measureSoon();
    }).observe(main,{subtree:true,childList:true,characterData:true});
    main.addEventListener('scroll',() => {
        clearTimeout(hoverTimer);
        if (!panel.hidden) setOpen(false);
        schedule();
    },{passive:true});
    main.addEventListener('load',measureSoon,true);
    document.fonts?.addEventListener('loadingdone',measureSoon);
    window.addEventListener('resize',positionPanel);
    nav.addEventListener('pointerenter',e => {
        clearTimeout(hoverTimer);
        if (e.pointerType === 'mouse' && !drag && !e.buttons && panel.hidden)
            hoverTimer = setTimeout(() => setOpen(true),170);
    });
    nav.addEventListener('pointerleave',e => {
        clearTimeout(hoverTimer);
        if (e.pointerType === 'mouse' && !list.contains(document.activeElement))
            hoverTimer = setTimeout(() => setOpen(false),120);
    });
    toggle.onpointerdown = e => {
        if (!e.isPrimary || e.button !== 0 || drag) return;
        clearTimeout(hoverTimer);
        suppressClick = false;
        drag = {id:e.pointerId, y:e.clientY, scroll:main.scrollTop, moved:false};
        toggle.setPointerCapture(e.pointerId);
    };
    toggle.onpointermove = e => {
        if (!drag || e.pointerId !== drag.id || !travel) return;
        const distance = e.clientY - drag.y;
        if (!drag.moved) {
            if (Math.abs(distance) < 3) return;
            drag.moved = true;
            destination = null;
            setOpen(false);
            nav.classList.add('dragging');
        }
        const max = main.scrollHeight - main.clientHeight;
        main.scrollTo({top:drag.scroll + distance * max / travel, behavior:'instant'});
    };
    function endDrag(e) {
        if (!drag || (e?.pointerId != null && e.pointerId !== drag.id)) return;
        const id = drag.id;
        suppressClick = drag.moved;
        drag = null;
        nav.classList.remove('dragging');
        if (toggle.hasPointerCapture(id)) toggle.releasePointerCapture(id);
    }
    toggle.onpointerup = toggle.onpointercancel = toggle.onlostpointercapture = endDrag;
    window.addEventListener('blur',() => {endDrag(); setOpen(false);});
    toggle.onclick = e => {
        if (!suppressClick || e.detail === 0) setOpen(e.pointerType === 'mouse' || panel.hidden);
        suppressClick = false;
    };
    nav.addEventListener('keydown',e => {
        if (e.key === 'Escape' && !panel.hidden) {
            e.preventDefault();
            setOpen(false);
            toggle.focus({preventScroll:true});
            return;
        }
        if (!['ArrowDown','ArrowUp','Home','End'].includes(e.key)) return;
        e.preventDefault();
        const from = document.activeElement.dataset.index;
        setOpen(true);
        let next = from === undefined ? active : Number(from) + (e.key === 'ArrowUp' ? -1 : 1);
        if (e.key === 'Home') next = 0;
        if (e.key === 'End') next = headings.length - 1;
        list.children[Math.max(0,Math.min(next,headings.length - 1))]?.focus();
    });
    nav.addEventListener('focusout',e => {if (!nav.contains(e.relatedTarget)) setOpen(false);});
    document.addEventListener('pointerdown',e => {if (!panel.hidden && !nav.contains(e.target)) setOpen(false);});
    list.onclick = e => {
        const heading = headings[e.target.closest('button')?.dataset.index];
        if (!heading?.isConnected) return;
        setOpen(false);
        toggle.focus({preventScroll:true});
        const top = main.scrollTop + heading.getBoundingClientRect().top - main.getBoundingClientRect().top;
        const target = Math.max(0, Math.min(top - main.clientHeight * 0.25 + 1, main.scrollHeight - main.clientHeight));
        destination = heading;
        if (Math.abs(target - main.scrollTop) <= 1) markDestination();
        else main.scrollTo({top:target, behavior:reduced.matches ? 'instant' : 'smooth'});

    };
    function markDestination() {
        const heading = destination;
        destination = null;
        if (!heading?.isConnected || reduced.matches) return;
        const rect = heading.getBoundingClientRect(), view = main.getBoundingClientRect();
        if (rect.bottom <= view.top || rect.top >= view.bottom) return;
        heading.animate([{backgroundColor:'color-mix(in srgb,var(--accent) 18%,transparent)'},{backgroundColor:'transparent'}],
            {duration:650,easing:'ease-out'});
    }
    main.addEventListener('scrollend',markDestination);
    schedule();
})();
