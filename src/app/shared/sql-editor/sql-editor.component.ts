import { AfterViewInit, ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, Input, NgZone, OnChanges, OnDestroy, ViewChild, booleanAttribute, forwardRef, inject, numberAttribute } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { basicSetup } from 'codemirror';
import { Compartment, EditorState, Transaction } from '@codemirror/state';
import { EditorView, keymap, placeholder } from '@codemirror/view';
import { indentWithTab, isolateHistory } from '@codemirror/commands';
import { HighlightStyle, indentService, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { PLSQL, sql } from '@codemirror/lang-sql';
import { openSearchPanel } from '@codemirror/search';
import { tags } from '@lezer/highlight';
import { formatDialect, plsql } from 'sql-formatter';

export const SQL_MAX_LENGTH = 1_000_000;

const colors = HighlightStyle.define([
  { tag: tags.keyword, color: '#2156ad', fontWeight: '600' },
  { tag: tags.comment, color: '#52744a', fontStyle: 'italic' },
  { tag: tags.string, color: '#a34025' },
  { tag: tags.number, color: '#8545a2' },
  { tag: tags.typeName, color: '#8d6015' },
  { tag: tags.function(tags.variableName), color: '#007078' },
  { tag: tags.operator, color: '#52677e' }
]);

const darkColors = HighlightStyle.define([
  {tag:tags.keyword,color:'#89caff',fontWeight:'600'},
  {tag:tags.comment,color:'#9bcbad',fontStyle:'italic'},
  {tag:tags.string,color:'#ffb698'},
  {tag:tags.number,color:'#eac0ff'},
  {tag:tags.typeName,color:'#ffdd98'},
  {tag:tags.function(tags.variableName),color:'#92ded8'},
  {tag:tags.operator,color:'#bed1ea'}
]);

const theme = EditorView.theme({
  '&': { height: '100%', backgroundColor: '#fbfcfe', color: '#183149', fontSize: '14px' },
  '&.cm-focused': { outline: '2px solid #005eb8', outlineOffset: '-2px' },
  '.cm-scroller': { overflow: 'auto', fontFamily: 'Consolas, "Courier New", monospace', lineHeight: '1.7' },
  '.cm-content': { padding: '12px 0', minHeight: '100%', caretColor: '#005eb8' },
  '.cm-line': { padding: '0 12px' },
  '.cm-gutters': { backgroundColor: '#eef3f7', color: '#748398', borderRight: '1px solid #dce5ed' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: '#eaf4ff' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { backgroundColor: '#c9e3ff' },
  '.cm-searchMatch': { backgroundColor: '#fff1ac' },
  '.cm-panels': { backgroundColor: '#eef5f8', color: '#183149' },
  '.cm-panel input, .cm-panel button': { fontFamily: 'inherit', fontSize: '13px', maxWidth: '100%' },
  '.cm-tooltip': { zIndex: '5', maxWidth: '90vw' }
});

const night = EditorView.theme({
  '&.cm-editor': {backgroundColor:'#102237',color:'#e6f0ff'},
  '& .cm-content': {caretColor:'#e6f0ff'},
  '& .cm-cursor': {borderLeftColor:'#e6f0ff'},
  '& .cm-gutters': {backgroundColor:'#162c44',color:'#adc6e0',borderColor:'#335069'},
  '& .cm-activeLine, & .cm-activeLineGutter': {backgroundColor:'#203b58'},
  '& .cm-searchMatch': {color:'#172947',backgroundColor:'#ffdf8c'},
  '& .cm-selectionBackground, &.cm-focused .cm-selectionBackground': {backgroundColor:'#365d82 !important'}
},{dark:true});

@Component({
  selector: 'app-sql-editor',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './sql-editor.component.html',
  styleUrl: './sql-editor.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => SqlEditorComponent), multi: true }]
})
export class SqlEditorComponent implements AfterViewInit, OnChanges, OnDestroy, ControlValueAccessor {
  @Input() value = '';
  @Input() label = 'Requête SQL';
  @Input({ transform: booleanAttribute }) readOnly = false;
  @Input({ transform: booleanAttribute }) disabled = false;
  @Input({ alias: 'maxlength', transform: numberAttribute }) maxLength = SQL_MAX_LENGTH;
  @ViewChild('editorHost', { static: true }) private host!: ElementRef<HTMLDivElement>;

  private zone = inject(NgZone);
  private changes = inject(ChangeDetectorRef);
  private access = new Compartment();
  private wrapping = new Compartment();
  private attributes = new Compartment();
  private formDisabled = false;
  private onChange: (value: string) => void = () => {};
  private onTouched: () => void = () => {};
  private view?: EditorView;
  expanded = false;
  dark = false;
  private palette = new Compartment();

  private appearance(){
    return this.dark ? [night,syntaxHighlighting(darkColors)] : [syntaxHighlighting(colors)];
  }

  toggleTheme(){
    if(this.isDisabled)return;
    this.dark=!this.dark;
    this.changes.markForCheck();
    this.view?.dispatch({effects:this.palette.reconfigure(this.appearance())});
  }

  async fullscreen(workspace:HTMLElement){
    if(this.isDisabled)return;
    try {
      if(document.fullscreenElement===workspace)await document.exitFullscreen();
      else await workspace.requestFullscreen();
    }catch {this.toggleExpanded();}
    this.view?.requestMeasure();
  }
  wrapLines = true;
  lineCount = 1;
  characterCount = 0;
  editorError = '';

  get isDisabled() { return this.disabled || this.formDisabled; }
  get canEdit() { return !this.readOnly && !this.isDisabled; }

  ngAfterViewInit() {
    this.zone.runOutsideAngular(() => {
      this.view = new EditorView({ state: this.state(this.value || ''), parent: this.host.nativeElement });
    });
  }

  ngOnChanges() {
    this.writeValue(this.value);
    this.configureAccess();
  }

  ngOnDestroy() { this.view?.destroy(); }

  writeValue(value: string | null) {
    this.value = value || '';
    this.characterCount = this.value.length;
    this.lineCount = this.value.split(/\r\n|\r|\n/).length;
    this.editorError = this.value.length > this.maxLength && !this.readOnly
      ? `Le SQL dépasse ${this.maxLength.toLocaleString('fr-FR')} caractères. Réduisez sa taille avant de l’enregistrer.` : '';
    if (this.view && this.view.state.sliceDoc() !== this.value) {
      this.zone.runOutsideAngular(() => this.view!.setState(this.state(this.value)));
    }
    this.changes.markForCheck();
  }

  registerOnChange(fn: (value: string) => void) { this.onChange = fn; }
  registerOnTouched(fn: () => void) { this.onTouched = fn; }
  setDisabledState(disabled: boolean) { this.formDisabled = disabled; this.configureAccess(); this.changes.markForCheck(); }

  toggleWrap() {
    this.wrapLines = !this.wrapLines;
    this.view?.dispatch({ effects: this.wrapping.reconfigure(this.wrapLines ? EditorView.lineWrapping : []) });
  }

  toggleExpanded() {
    this.expanded = !this.expanded;
    this.changes.markForCheck();
    this.view?.requestMeasure();
  }

  search() { if (this.view && !this.isDisabled) openSearchPanel(this.view); }

  formatSql() {
    if (!this.canEdit || !this.view || !this.value.trim()) return;
    try {
      let formatted = formatDialect(this.value, {
        dialect: plsql, tabWidth: 2, keywordCase: 'upper', identifierCase: 'preserve',
        functionCase: 'preserve', expressionWidth: 90
      });
      if (this.view.state.lineBreak === '\r\n') formatted = formatted.replace(/\r?\n/g, '\r\n');
      if (formatted.length > this.maxLength) { this.limitError(); return; }
      this.editorError = '';
      if (formatted !== this.value) this.view.dispatch({
        changes: { from: 0, to: this.view.state.doc.length, insert: formatted },
        annotations: [Transaction.userEvent.of('input.format'), isolateHistory.of('full')],
        selection: { anchor: 0 }, scrollIntoView: true
      });
      this.view.focus();
    } catch {
      this.editorError = 'Mise en forme indisponible pour cette syntaxe Oracle. Le SQL saisi est conservé.';
    }
    this.changes.markForCheck();
  }

  private state(value: string) {
    return EditorState.create({ doc: value, extensions: [
      basicSetup, sql({ dialect: PLSQL, upperCaseKeywords: true }), this.palette.of(this.appearance()), theme,
      // Hériter de l'indentation de la ligne courante pendant la saisie.
      indentService.of(() => null), indentUnit.of('  '),
      EditorState.lineSeparator.of(value.includes('\r\n') ? '\r\n' : '\n'),
      placeholder('SELECT …\nFROM …\nWHERE date_operation >= :date_debut'),
      this.access.of(this.accessExtensions()), this.attributes.of(this.contentAttributes()),
      this.wrapping.of(this.wrapLines ? EditorView.lineWrapping : []),
      EditorState.phrases.of({
        'Find': 'Rechercher', 'Replace': 'Remplacer', 'next': 'Suivant', 'previous': 'Précédent',
        'all': 'Tout sélectionner', 'match case': 'Respecter la casse', 'regexp': 'Expression régulière',
        'by word': 'Mot entier', 'replace': 'Remplacer', 'replace all': 'Tout remplacer',
        'close': 'Fermer', 'folded code': 'Code replié', 'unfold': 'Déplier'
      }),
      keymap.of([indentWithTab, { key: 'Mod-Shift-f', run: () => { this.zone.run(() => this.formatSql()); return true; } }]),
      EditorState.changeFilter.of(transaction => {
        if (!transaction.docChanged) return true;
        const nextLength = transaction.newDoc.length + (transaction.newDoc.lines - 1) * (transaction.startState.lineBreak.length - 1);
        if (nextLength <= this.maxLength || transaction.newDoc.length < transaction.startState.doc.length) return true;
        this.zone.run(() => this.limitError());
        return false;
      }),
      EditorView.updateListener.of(update => {
        if (update.docChanged) this.zone.run(() => {
          this.value = update.state.sliceDoc();
          this.characterCount = this.value.length;
          this.lineCount = update.state.doc.lines;
          this.editorError = '';
          this.onChange(this.value);
          this.changes.markForCheck();
        });
      }),
      EditorView.domEventHandlers({ blur: () => { this.zone.run(() => this.onTouched()); } })
    ] });
  }

  private accessExtensions() {
    return [EditorState.readOnly.of(!this.canEdit), EditorView.editable.of(this.canEdit)];
  }

  private contentAttributes() {
    return EditorView.contentAttributes.of({
      'aria-label': this.label, 'aria-multiline': 'true', 'aria-readonly': String(!this.canEdit),
      'aria-disabled': String(this.isDisabled), 'tabindex': this.isDisabled ? '-1' : '0', 'spellcheck': 'false'
    });
  }

  private configureAccess() {
    this.view?.dispatch({ effects: [this.access.reconfigure(this.accessExtensions()), this.attributes.reconfigure(this.contentAttributes())] });
  }

  private limitError() {
    this.editorError = `La limite est de ${this.maxLength.toLocaleString('fr-FR')} caractères. Le texte ajouté dépasse cette limite ; la saisie précédente est conservée.`;
    this.changes.markForCheck();
  }
}
