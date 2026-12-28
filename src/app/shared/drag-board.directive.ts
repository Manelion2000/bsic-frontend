import { Directive, ElementRef, EventEmitter, HostListener, NgZone, OnDestroy, Output } from '@angular/core';

export interface BoardDrop {
  kind: string;
  item: string;
  target: string;
  after: boolean;
}

/** Only accept a gesture started on this board. Never interpret external dataTransfer content. */
@Directive({selector: '[bsicDragBoard]', standalone: true})
export class DragBoardDirective implements OnDestroy {
  @Output() boardDrop = new EventEmitter<BoardDrop>();
  private source?: HTMLElement;
  private target?: HTMLElement;
  private touch?: {id: number; element: HTMLElement; x: number; y: number};
  private ghost?: HTMLElement;
  private suppressClick = false;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private ref: ElementRef<HTMLElement>, private zone: NgZone) {}
  private get board() { return this.ref.nativeElement; }

  private findSource(event: Event) {
    const el = (event.target as Element)?.closest<HTMLElement>('[data-kind][data-item]');
    return el && this.board.contains(el) && !el.matches(':disabled') ? el : undefined;
  }

  private start(el: HTMLElement) {
    this.source = el;
    this.board.dataset['dragging'] = el.dataset['kind'];
    el.classList.add('moving');
  }

  @HostListener('dragstart', ['$event'])
  begin(e: DragEvent) {
    const el = this.findSource(e);
    if (!el) return;
    if (this.touch) { e.preventDefault(); return; }
    this.start(el);
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = el.dataset['kind'] === 'step' ? 'move' : 'copyMove';
      e.dataTransfer.setData('text/plain', el.getAttribute('aria-label') || el.innerText);
    }
  }

  private mark(hit: Element | null, y: number) {
    const kind = this.source?.dataset['kind'];
    const el = hit?.closest<HTMLElement>('[data-target]');
    if (this.target !== el) this.clearTarget();
    if (!kind || !el || !this.board.contains(el) || !el.dataset['accept']?.split(' ').includes(kind)) {
      this.clearTarget();
      return;
    }
    const rect = el.getBoundingClientRect();
    const split = el.dataset['split']?.split(' ').includes(kind);
    this.target = el;
    el.dataset['over'] = split ? (y > rect.top + rect.height / 2 ? 'after' : 'before') : 'on';
    return el;
  }

  private over = (e: DragEvent) => {
    if (!this.source) return;
    e.preventDefault();
    const valid = this.mark(e.target as Element, e.clientY);
    if (e.dataTransfer) e.dataTransfer.dropEffect = !valid ? 'none' : this.source.dataset['kind'] === 'step' ? 'move' : 'copy';
  }

  @HostListener('dragleave', ['$event'])
  leave(e: DragEvent) {
    if (this.target?.contains(e.target as Node) && !this.target.contains(e.relatedTarget as Node | null)) this.clearTarget();
  }

  @HostListener('drop', ['$event'])
  drop(e: DragEvent) {
    if (!this.source) return;
    e.preventDefault();
    this.finish(e.target as Element, e.clientY);
  }

  private finish(hit: Element | null, y: number) {
    const source = this.source;
    const dest = this.mark(hit, y);
    const action = source && dest ? {
      kind: source.dataset['kind']!, item: source.dataset['item']!,
      target: dest.dataset['target']!, after: dest.dataset['over'] === 'after'
    } : null;
    this.cancel();
    if (action) this.boardDrop.emit(action);
  }

  @HostListener('pointerdown', ['$event'])
  down(e: PointerEvent) {
    if (e.pointerType === 'mouse' || !e.isPrimary || this.source) return;
    const el = this.findSource(e);
    if (!el) return;
    this.touch = {id: e.pointerId, element: el, x: e.clientX, y: e.clientY};
    if (el.hasPointerCapture?.(e.pointerId) === false && e.isTrusted) el.setPointerCapture(e.pointerId);
  }

  private move = (e: PointerEvent) => {
    const t = this.touch;
    if (!t || t.id !== e.pointerId) return;
    if (!this.source) {
      if (Math.hypot(t.x - e.clientX, t.y - e.clientY) < 7) return;
      this.start(t.element);
      this.ghost = document.createElement('div');
      this.ghost.setAttribute('aria-hidden','true');
      this.ghost.textContent = t.element.getAttribute('aria-label') || t.element.innerText;
      this.ghost.style.cssText = 'pointer-events:none;position:fixed;z-index:9999;max-width:220px;padding:8px 12px;background:#0a3158;color:white;border-radius:8px;font:600 13px sans-serif';
      this.board.appendChild(this.ghost);
    }
    e.preventDefault();
    this.ghost!.style.left = Math.max(4, Math.min(innerWidth - 230, e.clientX - 60)) + 'px';
    this.ghost!.style.top = Math.max(0, e.clientY - 58) + 'px';
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const scroller = hit?.closest<HTMLElement>('[data-scroll]');
    const rect = scroller?.getBoundingClientRect();
    if (scroller && rect && scroller.scrollHeight > scroller.clientHeight &&
        (e.clientY < rect.top + 36 || e.clientY > rect.bottom - 36)) {
      scroller.scrollBy(0, e.clientY < rect.top + 36 ? -12 : 12);
    } else if (e.clientY < 48 || e.clientY > innerHeight - 48) {
      window.scrollBy(0, e.clientY < 48 ? -14 : 14);
    }
    this.mark(hit, e.clientY);
  }

  @HostListener('pointerup', ['$event'])
  up(e: PointerEvent) {
    if (this.touch?.id !== e.pointerId) return;
    if (!this.source) { this.cancel(); return; }
    this.suppressClick = true;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.suppressClick = false, 350);
    this.finish(document.elementFromPoint(e.clientX, e.clientY), e.clientY);
  }

  // A touch release can synthesize a click on the original button.
  private blockClick = (e: MouseEvent) => {
    if (!this.suppressClick || e.detail === 0) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.suppressClick = false;
  };
  ngOnInit() {
    // Highlighting the target should not re-render the directory on every pointer move.
    this.zone.runOutsideAngular(() => {
      this.board.addEventListener('pointermove', this.move);
      this.board.addEventListener('dragover', this.over);
      this.board.addEventListener('click', this.blockClick, true);
    });
  }

  private clearTarget() {
    if (this.target) delete this.target.dataset['over'];
    this.target = undefined;
  }

  @HostListener('dragend')
  @HostListener('pointercancel')
  @HostListener('window:blur')
  @HostListener('document:keydown.escape')
  cancel() {
    this.clearTarget();
    this.source?.classList.remove('moving');
    delete this.board.dataset['dragging'];
    this.source = this.touch = undefined;
    this.ghost?.remove();
    this.ghost = undefined;
  }

  ngOnDestroy() {
    this.cancel();
    clearTimeout(this.timer);
    this.board.removeEventListener('pointermove', this.move);
    this.board.removeEventListener('dragover', this.over);
    this.board.removeEventListener('click', this.blockClick, true);
  }
}
