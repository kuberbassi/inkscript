import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ControlPanel } from './components/ControlPanel';
import { DrawModal } from './components/DrawModal';
import { OutputGallery } from './components/OutputGallery';
import { Toolbar } from './components/Toolbar';
import Aurora from './components/reactbits/Aurora';
import { CallChipStatus } from './components/reactbits/CallChip';
import ClickSpark from './components/reactbits/ClickSpark';
import WarmTooltip, { WarmTooltipGroup } from './components/reactbits/WarmTooltip';
import {
  DEFAULT_INITIAL_HTML,
  getAuroraStopsForInk,
  getThemeTokens,
  SHEET_GEOMETRY,
  STORAGE_KEYS
} from './constants/studioTokens';
import {
  generateHandwrittenPages,
  renderCurrentSheetToCanvas,
  snapBlocksToRuledGrid
} from './engine/canvasRenderer';
import {
  htmlToMarkdown,
  parsePlainMarkdownToHandwriting,
  sanitizeRichHTMLToHandwriting
} from './engine/markdownParser';
import { exportPagesToPDF } from './engine/pdfExporter';
import { useStudioState } from './hooks/useStudioState';
import { GeneratedPage } from './types/studio';

function stripInlineFontOverrides(el: HTMLElement): void {
  const styledEls = el.querySelectorAll<HTMLElement>('[style], font');
  styledEls.forEach((child) => {
    if (child.style) {
      child.style.fontSize = '';
      child.style.fontFamily = '';
      child.style.lineHeight = '';
      child.style.color = '';
    }
    if (child.tagName.toLowerCase() === 'font') {
      child.removeAttribute('size');
      child.removeAttribute('face');
      child.removeAttribute('color');
    }
  });
}

export const App: React.FC = () => {
  const {
    settings,
    expandedScale,
    exactLineHeightPx,
    smartBaselineOffsetPx,
    updateSettings,
    handlePresetChange,
    handleUploadFont,
    handleUploadPaperBg,
    handleClearPaperBg
  } = useStudioState();

  const [pages, setPages] = useState<GeneratedPage[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [chipStatus, setChipStatus] = useState<CallChipStatus>('idle');
  const [isDrawOpen, setIsDrawOpen] = useState(false);
  const [isExpandedEditor, setIsExpandedEditor] = useState(false);
  const [isOverlayReady, setIsOverlayReady] = useState(false);
  const [isTypingActive, setIsTypingActive] = useState(false);
  const [previewTick, setPreviewTick] = useState(0);

  const pageElRef = useRef<HTMLDivElement | null>(null);
  const paperContentRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const previewRenderSeqRef = useRef(0);

  const tokens = useMemo(
    () => getThemeTokens(settings.darkMode),
    [settings.darkMode]
  );

  const auroraStops = useMemo(
    () => getAuroraStopsForInk(settings.inkColor),
    [settings.inkColor]
  );

  // Load initial editor content once
  useEffect(() => {
    if (paperContentRef.current) {
      const savedContent = localStorage.getItem(STORAGE_KEYS.CONTENT);
      const isLegacySkill = savedContent && savedContent.includes('Skill ');
      if (isLegacySkill) {
        try {
          localStorage.setItem(STORAGE_KEYS.CONTENT, DEFAULT_INITIAL_HTML);
        } catch {
          // Ignore quota error
        }
      }
      paperContentRef.current.innerHTML =
        (isLegacySkill ? null : savedContent) || DEFAULT_INITIAL_HTML;
      stripInlineFontOverrides(paperContentRef.current);
      setPreviewTick((t) => t + 1);
    }
  }, []);

  // Cleanup debounce timers on unmount
  useEffect(() => {
    return () => {
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      if (scrollRafRef.current) window.cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  const bumpPreviewImmediate = useCallback(() => {
    if (typingTimerRef.current) {
      window.clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
    setIsTypingActive(false);
    setPreviewTick((t) => t + 1);
  }, []);

  // Keep tables & images snapped to ruled grid even when Realism is Off or while typing
  useEffect(() => {
    const pageEl = pageElRef.current;
    const paperEl = paperContentRef.current;
    if (!pageEl || !paperEl) return;
    const pageRect = pageEl.getBoundingClientRect();
    const scaleFactorY =
      pageRect.height > 0 ? SHEET_GEOMETRY.HEIGHT_PX / pageRect.height : 1;
    snapBlocksToRuledGrid(paperEl, exactLineHeightPx, scaleFactorY);
  }, [exactLineHeightPx, settings.fontSizePt, settings.leftPaddingPx, previewTick, isExpandedEditor]);

  // Render Live Realism Preview Overlay (Tier 1 + Tier 2 vector engine directly in Sheet Canvas)
  useEffect(() => {
    if (isGenerating || isTypingActive || settings.realismIntensity <= 0) {
      if (settings.realismIntensity <= 0) {
        setIsOverlayReady(false);
      }
      return;
    }

    const pageEl = pageElRef.current;
    const paperEl = paperContentRef.current;
    const canvasEl = previewCanvasRef.current;
    if (!pageEl || !paperEl || !canvasEl) return;

    const seq = ++previewRenderSeqRef.current;
    let cancelled = false;

    const runPreviewRender = async () => {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
      if (cancelled || seq !== previewRenderSeqRef.current) return;

      const dpr = window.devicePixelRatio || 1;
      const previewScale = isExpandedEditor
        ? Math.min(4.5, Math.max(3.5, dpr * expandedScale * 2.2))
        : Math.min(3.5, Math.max(2.5, dpr * 2));
      await renderCurrentSheetToCanvas(
        pageEl,
        paperEl,
        settings,
        exactLineHeightPx,
        settings.realismSeed,
        {
          scaleOverride: previewScale,
          scrollTop: pageEl.scrollTop,
          targetCanvas: canvasEl
        }
      );
      if (!cancelled && seq === previewRenderSeqRef.current) {
        setIsOverlayReady(true);
      }
    };

    const rafId = window.requestAnimationFrame(() => {
      void runPreviewRender();
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [
    settings,
    exactLineHeightPx,
    smartBaselineOffsetPx,
    isGenerating,
    isTypingActive,
    isExpandedEditor,
    expandedScale,
    previewTick
  ]);

  // Close expanded editor on Escape key
  useEffect(() => {
    if (!isExpandedEditor) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsExpandedEditor(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isExpandedEditor]);

  const saveEditorContent = useCallback(() => {
    if (paperContentRef.current) {
      try {
        localStorage.setItem(
          STORAGE_KEYS.CONTENT,
          paperContentRef.current.innerHTML
        );
      } catch {
        // Ignore quota error
      }
    }
  }, []);

  const handleEditorInput = useCallback(() => {
    saveEditorContent();
    setIsTypingActive(true);
    if (typingTimerRef.current) {
      window.clearTimeout(typingTimerRef.current);
    }
    typingTimerRef.current = window.setTimeout(() => {
      setIsTypingActive(false);
      setPreviewTick((t) => t + 1);
    }, 360);
  }, [saveEditorContent]);

  const handlePageScroll = useCallback(() => {
    if (settings.realismIntensity <= 0 || isTypingActive || isGenerating) return;
    if (scrollRafRef.current) window.cancelAnimationFrame(scrollRafRef.current);
    scrollRafRef.current = window.requestAnimationFrame(() => {
      setPreviewTick((t) => t + 1);
    });
  }, [settings.realismIntensity, isTypingActive, isGenerating]);

  const handlePaste = useCallback(
    (e: React.ClipboardEvent<HTMLDivElement>) => {
      e.preventDefault();
      const htmlData = e.clipboardData.getData('text/html');
      const plainText = e.clipboardData.getData('text/plain');

      const hasRichStructure =
        /<(h[1-4]|table|pre|ul|ol|strong|b|em|i)\b/i.test(htmlData);
      const hasRawMarkdownSyntax =
        /(^#{1,6}\s|```|\*\*.+?\*\*|^\s*\|?\s*:?-{2,}:?\s*\|)/m.test(plainText);

      let finalHTML = '';
      if (htmlData && htmlData.trim().length > 0 && (hasRichStructure || !hasRawMarkdownSyntax)) {
        finalHTML = sanitizeRichHTMLToHandwriting(htmlData);
      }
      if (!finalHTML) {
        finalHTML = parsePlainMarkdownToHandwriting(plainText);
      }

      document.execCommand('insertHTML', false, finalHTML);
      if (paperContentRef.current) {
        stripInlineFontOverrides(paperContentRef.current);
      }
      saveEditorContent();
      bumpPreviewImmediate();
    },
    [saveEditorContent, bumpPreviewImmediate]
  );

  const handleCopy = useCallback((e: React.ClipboardEvent<HTMLDivElement>) => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) return;

    const range = selection.getRangeAt(0);
    const tempDiv = document.createElement('div');
    tempDiv.appendChild(range.cloneContents());

    const mdText = htmlToMarkdown(tempDiv);
    const htmlSnippet = tempDiv.innerHTML;

    if (mdText && e.clipboardData) {
      e.preventDefault();
      e.clipboardData.setData('text/plain', mdText);
      e.clipboardData.setData('text/html', htmlSnippet);
    }
  }, []);

  const handleToolbarCommand = useCallback(
    (cmd: string) => {
      paperContentRef.current?.focus();
      document.execCommand(cmd, false, undefined);
      saveEditorContent();
      bumpPreviewImmediate();
    },
    [saveEditorContent, bumpPreviewImmediate]
  );

  const handleToolbarInsert = useCallback(
    (text: string) => {
      paperContentRef.current?.focus();
      document.execCommand('insertText', false, text);
      saveEditorContent();
      bumpPreviewImmediate();
    },
    [saveEditorContent, bumpPreviewImmediate]
  );

  const handleToolbarHeading1 = useCallback(() => {
    paperContentRef.current?.focus();
    const sel = window.getSelection();
    if (sel && sel.toString().length > 0) {
      document.execCommand('underline', false, undefined);
      document.execCommand('justifyCenter', false, undefined);
    } else {
      document.execCommand(
        'insertHTML',
        false,
        '<div style="text-align: center;" data-hw-heading="true"><u>Heading Title</u></div><br/>'
      );
    }
    saveEditorContent();
    bumpPreviewImmediate();
  }, [saveEditorContent, bumpPreviewImmediate]);

  const handleAddSketchToPaper = useCallback(
    (dataUrl: string) => {
      if (!paperContentRef.current) return;
      const img = document.createElement('img');
      img.src = dataUrl;
      img.style.maxWidth = '100%';
      paperContentRef.current.appendChild(img);
      saveEditorContent();
      bumpPreviewImmediate();
    },
    [saveEditorContent, bumpPreviewImmediate]
  );

  const handleGenerate = useCallback(async () => {
    if (!pageElRef.current || !paperContentRef.current) return;
    if (isExpandedEditor) {
      setIsExpandedEditor(false);
      await new Promise((r) => setTimeout(r, 60));
    }

    setIsGenerating(true);
    setChipStatus('running');

    await new Promise((r) => setTimeout(r, 120));

    try {
      const rendered = await generateHandwrittenPages(
        pageElRef.current,
        paperContentRef.current,
        containerRef.current,
        settings,
        exactLineHeightPx
      );
      setPages(rendered);
      setChipStatus('done');
    } catch {
      setChipStatus('error');
    } finally {
      setIsGenerating(false);
    }
  }, [settings, exactLineHeightPx, isExpandedEditor]);

  const handleRemovePage = useCallback((index: number) => {
    setPages((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const handleMoveLeft = useCallback((index: number) => {
    if (index === 0) return;
    setPages((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(index - 1, 0, item);
      return next;
    });
  }, []);

  const handleMoveRight = useCallback((index: number) => {
    setPages((prev) => {
      if (index + 1 >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(index + 1, 0, item);
      return next;
    });
  }, []);

  const handleClearAll = useCallback(() => {
    setPages([]);
    setChipStatus('idle');
  }, []);

  const handleDownloadPDF = useCallback(() => {
    exportPagesToPDF(pages);
  }, [pages]);

  const showLiveRealismOverlay =
    settings.realismIntensity > 0 &&
    isOverlayReady &&
    !isTypingActive &&
    !isGenerating;

  const pageClassNames = [
    'page-a',
    settings.showTopMargin ? 'top-margined' : '',
    settings.showLeftMargin ? 'left-margined' : '',
    settings.showRuledLines ? 'lines' : '',
    settings.customPaperBgUrl ? 'custom-paper-bg' : '',
    showLiveRealismOverlay ? 'realism-overlay-active' : ''
  ]
    .filter(Boolean)
    .join(' ');

  const modalZoomWidth = Math.round(SHEET_GEOMETRY.WIDTH_PX * expandedScale);
  const modalZoomHeight = Math.round(SHEET_GEOMETRY.HEIGHT_PX * expandedScale);

  return (
    <ClickSpark
      sparkColor={tokens.sparkColors}
      sparkSize={10}
      sparkRadius={22}
      sparkCount={8}
      sparkWidth={1.6}
      duration={420}
      easing="ease-out"
    >
      {/* Top Margin Colorful Aurora Effect Synced & Optimized */}
      <div className="aurora-top-banner" aria-hidden="true">
        <Aurora
          colorStops={auroraStops}
          amplitude={0.85}
          blend={0.55}
          speed={0.75}
          height={0.55}
          opacity={tokens.auroraOpacity}
          lightMode={!settings.darkMode}
          mouseInteraction
        />
      </div>

      <main className="studio-main">
        <WarmTooltipGroup delay={300} warmWindow={400}>
          <header className="app-header">
            <div className="header-brand">
              <div className="brand-badge">
                <i className="ph-fill ph-pen-nib"></i>
                <span>InkScript Studio</span>
              </div>
              <h1>InkScript</h1>
              <p className="subtitle">
                Transform digital notes &amp; Markdown into realistic, print-ready A4 handwritten notebook sheets
              </p>
            </div>

            <div className="header-actions">
              <WarmTooltip
                content={
                  settings.darkMode
                    ? 'Switch to Light Mode'
                    : 'Switch to Dark Mode'
                }
                shortcut="Theme"
                side="bottom"
              >
                <button
                  type="button"
                  className="dark-mode-toggle"
                  aria-label="Toggle Theme"
                  onClick={() =>
                    updateSettings({ darkMode: !settings.darkMode })
                  }
                >
                  {settings.darkMode ? (
                    <i className="ph ph-sun" style={{ fontSize: '17px' }}></i>
                  ) : (
                    <i className="ph ph-moon" style={{ fontSize: '17px' }}></i>
                  )}
                </button>
              </WarmTooltip>
            </div>
          </header>

          <section className="generate-image-section">
            <div className="display-flex output-grid responsive-flex">
              {isExpandedEditor && (
                <div
                  className="sheet-modal-backdrop"
                  onClick={() => setIsExpandedEditor(false)}
                />
              )}

              <div
                className={`flex-1 page-container-super ${
                  isExpandedEditor ? 'expanded-modal-mode' : ''
                }`}
                style={
                  isExpandedEditor
                    ? ({
                        '--modal-sheet-scale': expandedScale,
                        '--modal-stage-w': `${modalZoomWidth}px`,
                        '--modal-stage-h': `${modalZoomHeight}px`
                      } as React.CSSProperties)
                    : undefined
                }
              >
                <div className="section-header-row">
                  <div className="section-header-title-group">
                    <h2 style={{ margin: 0 }}>
                      {isExpandedEditor
                        ? 'Expanded Sheet Editor'
                        : 'Sheet Canvas'}
                    </h2>
                    <span className="sheet-live-pill">Live</span>
                  </div>

                  <div className="section-header-actions">
                    <WarmTooltip
                      content="Insert diagram image or open freehand sketch pad"
                      shortcut="Diagram"
                      side="top"
                    >
                      <button
                        type="button"
                        id="draw-diagram-button"
                        className="draw-button"
                        onClick={() => setIsDrawOpen(true)}
                      >
                        <i className="ph ph-image-square"></i>
                        <span>Diagram</span>
                      </button>
                    </WarmTooltip>

                    <WarmTooltip
                      content={
                        isExpandedEditor
                          ? 'Exit Pop-Up View (Esc)'
                          : 'Expand Sheet in Pop-Up View for Large Editing'
                      }
                      shortcut={isExpandedEditor ? 'Esc' : 'Zoom'}
                      side="top"
                    >
                      <button
                        type="button"
                        className="draw-button expand-sheet-btn"
                        onClick={() => setIsExpandedEditor((v) => !v)}
                      >
                        <i
                          className={
                            isExpandedEditor
                              ? 'ph ph-arrows-in-simple'
                              : 'ph ph-arrows-out-simple'
                          }
                        ></i>
                        <span>{isExpandedEditor ? 'Minimize' : 'Pop-Up'}</span>
                      </button>
                    </WarmTooltip>
                  </div>
                </div>

                <Toolbar
                  onCommand={handleToolbarCommand}
                  onInsert={handleToolbarInsert}
                  onHeading1={handleToolbarHeading1}
                />

                <div className="flex-1 page-container">
                  <div className="sheet-zoom-stage">
                    <div className="sheet-canvas-stage">
                      <div
                        ref={pageElRef}
                        className={pageClassNames}
                        onScroll={handlePageScroll}
                        style={{
                          fontSize: `${settings.fontSizePt}pt`,
                          lineHeight: `${exactLineHeightPx}px`,
                          wordSpacing: `${settings.wordSpacingPx}px`,
                          letterSpacing: `${settings.letterSpacingPt}pt`,
                          backgroundImage: settings.customPaperBgUrl
                            ? `url("${settings.customPaperBgUrl}")`
                            : undefined
                        }}
                      >
                        <div
                          contentEditable
                          suppressContentEditableWarning
                          className="top-margin"
                        />
                        <div
                          ref={containerRef}
                          className="display-flex left-margin-and-content"
                        >
                          <div
                            contentEditable
                            suppressContentEditableWarning
                            className="left-margin"
                          />
                          <div
                            ref={paperContentRef}
                            id="note"
                            className="paper-content"
                            contentEditable
                            suppressContentEditableWarning
                            style={{
                              paddingTop: `${smartBaselineOffsetPx}px`,
                              paddingLeft: `${settings.leftPaddingPx}px`
                            }}
                            onInput={handleEditorInput}
                            onPaste={handlePaste}
                            onCopy={handleCopy}
                          />
                        </div>
                      </div>
                      <canvas
                        ref={previewCanvasRef}
                        className="live-realism-overlay"
                        aria-hidden="true"
                        style={{
                          opacity: showLiveRealismOverlay ? 1 : 0
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <ControlPanel
                settings={settings}
                isGenerating={isGenerating}
                chipStatus={chipStatus}
                pageCount={pages.length}
                onUpdate={updateSettings}
                onPresetChange={handlePresetChange}
                onUploadFont={handleUploadFont}
                onUploadPaperBg={handleUploadPaperBg}
                onClearPaperBg={handleClearPaperBg}
                onGenerate={handleGenerate}
              />
            </div>
          </section>
        </WarmTooltipGroup>

        <OutputGallery
          pages={pages}
          darkMode={settings.darkMode}
          onRemovePage={handleRemovePage}
          onMoveLeft={handleMoveLeft}
          onMoveRight={handleMoveRight}
          onClearAll={handleClearAll}
          onDownloadPDF={handleDownloadPDF}
        />

        <DrawModal
          isOpen={isDrawOpen}
          inkColor={settings.inkColor}
          onClose={() => setIsDrawOpen(false)}
          onAddImageToPaper={handleAddSketchToPaper}
        />
      </main>

      <footer
        className={`site-footer ${
          isExpandedEditor ? 'pointer-events-none opacity-0 invisible' : ''
        }`}
      >
        <div className="site-footer-inner">
          <a
            className="footer-signature"
            href="https://kuberbassi.com"
            target="_blank"
            rel="noreferrer"
            aria-label="Kuber Bassi website"
          >
            <span className="footer-mark" aria-hidden="true">
              KB
            </span>
            <span className="footer-credit">
              <span>Crafted by</span>
              <strong>Kuber Bassi</strong>
            </span>
          </a>

          <p className="footer-copyright">
            <span>© {new Date().getFullYear() <= 2026 ? '2026' : `2026-${String(new Date().getFullYear()).slice(-2)}`} <a href="https://kuberbassi.com" target="_blank" rel="noopener noreferrer" style={{ color: "inherit", textDecoration: "none" }}>Kuber Bassi</a></span>
            <span className="footer-separator" aria-hidden="true">
              /
            </span>
            <span>InkScript</span>
          </p>

          <nav className="footer-links" aria-label="Footer links">
            <a href="https://kuberbassi.com" target="_blank" rel="noreferrer">
              kuberbassi.com
              <i className="ph ph-arrow-up-right" aria-hidden="true"></i>
            </a>
            <a
              href="https://github.com/kuberbassi/inkscript"
              target="_blank"
              rel="noreferrer"
            >
              <i className="ph ph-github-logo" aria-hidden="true"></i>
              Repository
              <i className="ph ph-arrow-up-right" aria-hidden="true"></i>
            </a>
          </nav>
        </div>
      </footer>
    </ClickSpark>
  );
};
