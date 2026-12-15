import { Component, ViewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule, NgForm } from '@angular/forms';
import { EditorView } from '@codemirror/view';
import { insertNewlineAndIndent, undo } from '@codemirror/commands';
import { SqlEditorComponent, SQL_MAX_LENGTH } from './sql-editor.component';

@Component({ standalone: true, imports: [FormsModule, SqlEditorComponent], template: `
  <form #form="ngForm"><app-sql-editor name="sql" [(ngModel)]="value" required [maxlength]="limit" [disabled]="disabled" /></form>
` })
class EditorFormHost {
  value = '';
  limit = SQL_MAX_LENGTH;
  disabled = false;
  @ViewChild('form') form!: NgForm;
}

describe('SqlEditorComponent', () => {
  let fixture: ComponentFixture<SqlEditorComponent>;
  const viewOf = (element: HTMLElement) => EditorView.findFromDOM(element.querySelector('.cm-editor') as HTMLElement)!;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [SqlEditorComponent, EditorFormHost] }).compileComponents();
    fixture = TestBed.createComponent(SqlEditorComponent);
  });

  afterEach(() => fixture.destroy());

  function editor(value: string, readOnly = false) {
    fixture.componentRef.setInput('value', value);
    fixture.componentRef.setInput('readOnly', readOnly);
    fixture.detectChanges();
    return viewOf(fixture.nativeElement);
  }

  it('charge 700 lignes et plus de 50 000 caractères sans tronquer ni notifier une modification', () => {
    const source = 'SELECT 1\r\n' + ('-- ' + 'x'.repeat(120) + '\r\n').repeat(698) + 'FROM dual';
    const changed = jasmine.createSpy('changed');
    fixture.componentInstance.registerOnChange(changed);
    const view = editor(source);
    expect(source.length).toBeGreaterThan(50000);
    expect(view.state.doc.lines).toBe(700);
    expect(view.state.sliceDoc()).toBe(source);
    expect(fixture.componentInstance.characterCount).toBe(source.length);
    expect(changed).not.toHaveBeenCalled();
    view.dispatch({ changes: { from: view.state.doc.length, insert: ' -- fin' } });
    expect(changed).toHaveBeenCalledWith(source + ' -- fin');
  });

  it('colore les mots clés et affiche le SQL comme du texte, y compris les balises HTML', () => {
    editor("SELECT '<script>alert(1)</script>' FROM dual -- commentaire", true);
    const content: HTMLElement = fixture.nativeElement.querySelector('.cm-content');
    expect(content.textContent).toContain('<script>');
    expect(content.querySelector('script')).toBeNull();
    expect(content.querySelectorAll('span').length).toBeGreaterThan(0);
    expect(fixture.nativeElement.querySelector('.cm-lineNumbers')).not.toBeNull();
    expect(content.isContentEditable).toBeFalse();
    expect(fixture.nativeElement.textContent).not.toContain('Formater SQL');
  });

  it('formate le SQL Oracle en préservant les paramètres, commentaires, littéraux et identifiants', () => {
    const source = `select "NomClient", q'[SELECT :faux; ''texte]' as message, 'AbC' as texte from operations where jour>=:date_debut -- contrôle`;
    const view = editor(source);
    fixture.componentInstance.formatSql();
    const formatted = view.state.sliceDoc();
    expect(formatted).toContain('SELECT\n');
    expect(formatted).toContain('"NomClient"');
    expect(formatted).toContain("q'[SELECT :faux; ''texte]'");
    expect(formatted).toContain("'AbC'");
    expect(formatted).toContain(':date_debut');
    expect(formatted).toContain('-- contrôle');
    expect(undo(view)).toBeTrue();
    expect(view.state.sliceDoc()).toBe(source);
  });

  it('conserve la saisie si le formateur ne reconnaît pas la syntaxe', () => {
    const source = "select 'chaîne non terminée";
    const view = editor(source);
    fixture.componentInstance.formatSql();
    fixture.detectChanges();
    expect(view.state.sliceDoc()).toBe(source);
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('conservé');
  });

  it('indente une nouvelle ligne et active le retour visuel sans changer le SQL', () => {
    const view = editor('SELECT\n  id,');
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    insertNewlineAndIndent(view);
    expect(view.state.sliceDoc()).toMatch(/id,\n  $/);
    const original = view.state.sliceDoc();
    expect(view.contentDOM.classList.contains('cm-lineWrapping')).toBeTrue();
    fixture.componentInstance.toggleWrap();
    expect(view.contentDOM.classList.contains('cm-lineWrapping')).toBeFalse();
    expect(view.state.sliceDoc()).toBe(original);
    const originalSql=view.state.doc.toString();
    fixture.componentInstance.toggleTheme();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.sql-workspace.night')).not.toBeNull();
    expect(view.state.doc.toString()).toEqual(originalSql);
    fixture.componentInstance.toggleExpanded();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.sql-workspace.expanded')).not.toBeNull();
  });

  it('ouvre la recherche et respecte la désactivation pendant un enregistrement', () => {
    const view = editor('SELECT 1 FROM dual');
    fixture.componentInstance.search();
    expect(fixture.nativeElement.querySelector('.cm-search')).not.toBeNull();
    fixture.componentInstance.setDisabledState(true);
    fixture.detectChanges();
    expect(view.state.readOnly).toBeTrue();
    expect(view.contentDOM.isContentEditable).toBeFalse();
    expect([...fixture.nativeElement.querySelectorAll('button')].filter((button: any) => !button.disabled && !button.closest('.cm-editor')).length).toBe(0);
  });

  it('refuse un collage trop long en conservant intégralement le contenu précédent', () => {
    fixture.componentRef.setInput('maxlength', 25);
    const view = editor('SELECT 1 FROM dual');
    view.dispatch({ changes: { from: view.state.doc.length, insert: 'x'.repeat(30) } });
    fixture.detectChanges();
    expect(view.state.sliceDoc()).toBe('SELECT 1 FROM dual');
    expect(fixture.componentInstance.editorError).toContain('conservée');
  });

  it('propage la saisie et la validation au formulaire Angular', async () => {
    const host = TestBed.createComponent(EditorFormHost);
    try {
      host.detectChanges();
      await host.whenStable();
      expect(host.componentInstance.form.invalid).toBeTrue();
      const view = viewOf(host.nativeElement);
      view.dispatch({ changes: { from: 0, insert: 'SELECT 1 FROM dual' } });
      host.detectChanges();
      await host.whenStable();
      expect(host.componentInstance.value).toBe('SELECT 1 FROM dual');
      expect(host.componentInstance.form.valid).toBeTrue();
      host.componentInstance.limit = 10;
      host.detectChanges();
      await host.whenStable();
      expect(host.componentInstance.form.invalid).toBeTrue();
    } finally { host.destroy(); }
  });
});
