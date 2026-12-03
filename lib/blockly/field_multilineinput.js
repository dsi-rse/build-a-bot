var BlocklyMultiline = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);
  var fml_exports = {};
  __export(fml_exports, {
    FieldMultilineInput: () => FieldMultilineInput,
    registerFieldMultilineInput: () => registerFieldMultilineInput
  });
  /**
   * @license
   * Copyright 2023 Google LLC
   * SPDX-License-Identifier: Apache-2.0
   */
  const Blockly = window.Blockly;
  const _FieldMultilineInput = class _FieldMultilineInput extends Blockly.FieldTextInput {
    /**
     * @param value The initial content of the field.  Should cast to a string.
     *     Defaults to an empty string if null or undefined.  Also accepts
     *     Field.SKIP_SETUP if you wish to skip setup (only used by subclasses
     *     that want to handle configuration and setting the field value after
     *     their own constructors have run).
     * @param validator An optional function that is called to validate any
     *     constraints on what the user entered.  Takes the new text as an
     *     argument and returns either the accepted text, a replacement text, or
     *     null to abort the change.
     * @param config A map of options used to configure the field.
     *     See the [field creation documentation]{@link
     * https://www.npmjs.com/package/@blockly/field-multilineinput}
     * for a list of properties this parameter supports.
     */
    constructor(value, validator, config) {
      super(Blockly.Field.SKIP_SETUP);
      /**
       * The SVG group element that will contain a text element for each text row
       *     when initialized.
       */
      __publicField(this, "textGroup", null);
      /**
       * Defines the maximum number of lines of field.
       * If exceeded, scrolling functionality is enabled.
       */
      // eslint-disable-next-line @typescript-eslint/naming-convention
      __publicField(this, "maxLines_", Infinity);
      /** Whether Y overflow is currently occurring. */
      // eslint-disable-next-line @typescript-eslint/naming-convention
      __publicField(this, "isOverflowedY_", false);
      /** The hint bar DOM element while the editor is open. */
      __publicField(this, "hintElement", null);
      /**
       * Cached natural width of the hint bar in px, keyed by scale.
       * Invalidated when zoom changes to avoid stale measurements.
       */
      __publicField(this, "cachedHintWidth", null);
      if (value === Blockly.Field.SKIP_SETUP) return;
      if (config) {
        this.configure_(config);
      }
      this.setValue(value);
      if (validator) {
        this.setValidator(validator);
      }
    }
    /**
     * Configure the field based on the given map of options.
     *
     * @param config A map of options to configure the field based on.
     */
    // eslint-disable-next-line @typescript-eslint/naming-convention
    configure_(config) {
      super.configure_(config);
      if (config.maxLines) this.setMaxLines(config.maxLines);
    }
    /**
     * Serializes this field's value to XML.
     * Should only be called by Blockly.Xml.
     *
     * @param fieldElement The element to populate with info about the field's
     *     state.
     * @returns The element containing info about the field's state.
     */
    toXml(fieldElement) {
      fieldElement.textContent = this.getValue().replace(
        /\n/g,
        "&#10;"
      );
      return fieldElement;
    }
    /**
     * Sets the field's value based on the given XML element.  Should only be
     * called by Blockly.Xml.
     *
     * @param fieldElement The element containing info about the field's state.
     */
    fromXml(fieldElement) {
      this.setValue(fieldElement.textContent.replace(/&#10;/g, "\n"));
    }
    /**
     * Saves this field's value.
     * This function only exists for subclasses of FieldMultilineInput which
     * predate the load/saveState API and only define to/fromXml.
     *
     * @returns The state of this field.
     */
    saveState() {
      const legacyState = this.saveLegacyState(_FieldMultilineInput);
      if (legacyState !== null) {
        return legacyState;
      }
      return this.getValue();
    }
    /**
     * Sets the field's value based on the given state.
     * This function only exists for subclasses of FieldMultilineInput which
     * predate the load/saveState API and only define to/fromXml.
     *
     * @param state The state of the variable to assign to this variable field.
     */
    loadState(state) {
      if (this.loadLegacyState(Blockly.Field, state)) {
        return;
      }
      this.setValue(state);
    }
    /**
     * Create the block UI for this field.
     */
    initView() {
      this.createBorderRect_();
      this.textGroup = Blockly.utils.dom.createSvgElement(
        Blockly.utils.Svg.G,
        {
          class: "blocklyEditableField"
        },
        this.fieldGroup_
      );
      if (this.fieldGroup_) {
        Blockly.utils.dom.addClass(this.fieldGroup_, "blocklyField");
      }
    }
    /**
     * Get the text from this field as displayed on screen.  May differ from
     * getText due to ellipsis, and other formatting.
     *
     * @returns Currently displayed text.
     */
    // eslint-disable-next-line @typescript-eslint/naming-convention
    getDisplayText_() {
      const block = this.getSourceBlock();
      if (!block) {
        throw new Error(
          "The field has not yet been attached to its input. Call appendField to attach it."
        );
      }
      let textLines = this.getText();
      if (!textLines) {
        return Blockly.Field.NBSP;
      }
      const lines = textLines.split("\n");
      textLines = "";
      const displayLinesNumber = this.isOverflowedY_ ? this.maxLines_ : lines.length;
      for (let i = 0; i < displayLinesNumber; i++) {
        let text = lines[i];
        if (text.length > this.maxDisplayLength) {
          text = text.substring(0, this.maxDisplayLength - 4) + "...";
        } else if (this.isOverflowedY_ && i === displayLinesNumber - 1) {
          text = text.substring(0, text.length - 3) + "...";
        }
        text = text.replace(/\s/g, Blockly.Field.NBSP);
        textLines += text;
        if (i !== displayLinesNumber - 1) {
          textLines += "\n";
        }
      }
      if (block.RTL) {
        textLines += "\u200F";
      }
      return textLines;
    }
    /**
     * Called by setValue if the text input is valid.  Updates the value of the
     * field, and updates the text of the field if it is not currently being
     * edited (i.e. handled by the htmlInput_).  Is being redefined here to update
     * overflow state of the field.
     *
     * @param newValue The value to be saved.  The default validator guarantees
     *     that this is a string.
     */
    // eslint-disable-next-line @typescript-eslint/naming-convention
    doValueUpdate_(newValue) {
      super.doValueUpdate_(newValue);
      if (this.value_ !== null) {
        this.isOverflowedY_ = this.value_.split("\n").length > this.maxLines_;
      }
    }
    /** Updates the text of the textElement. */
    // eslint-disable-next-line @typescript-eslint/naming-convention
    render_() {
      const block = this.getSourceBlock();
      if (!block) {
        throw new Error(
          "The field has not yet been attached to its input. Call appendField to attach it."
        );
      }
      let currentChild;
      const textGroup = this.textGroup;
      while (currentChild = textGroup.firstChild) {
        textGroup.removeChild(currentChild);
      }
      const constants = this.getConstants();
      if (!constants) throw Error("Constants not found");
      const lines = this.getDisplayText_().split("\n");
      let y = 0;
      for (let i = 0; i < lines.length; i++) {
        const lineHeight = constants.FIELD_TEXT_HEIGHT + constants.FIELD_BORDER_RECT_Y_PADDING;
        const span = Blockly.utils.dom.createSvgElement(
          Blockly.utils.Svg.TEXT,
          {
            class: "blocklyText blocklyMultilineText",
            x: constants.FIELD_BORDER_RECT_X_PADDING,
            y: y + constants.FIELD_BORDER_RECT_Y_PADDING,
            dy: constants.FIELD_TEXT_BASELINE
          },
          textGroup
        );
        span.appendChild(document.createTextNode(lines[i]));
        y += lineHeight;
      }
      if (this.isBeingEdited_) {
        const htmlInput = this.htmlInput_;
        if (this.isOverflowedY_) {
          Blockly.utils.dom.addClass(
            htmlInput,
            "blocklyHtmlTextAreaInputOverflowedY"
          );
        } else {
          Blockly.utils.dom.removeClass(
            htmlInput,
            "blocklyHtmlTextAreaInputOverflowedY"
          );
        }
      }
      this.updateSize_();
      if (this.isBeingEdited_) {
        if (block.RTL) {
          setTimeout(this.resizeEditor_.bind(this), 0);
        } else {
          this.resizeEditor_();
        }
        const htmlInput = this.htmlInput_;
        if (!this.isTextValid_) {
          Blockly.utils.dom.addClass(htmlInput, "blocklyInvalidInput");
          Blockly.utils.aria.setState(
            htmlInput,
            Blockly.utils.aria.State.INVALID,
            true
          );
        } else {
          Blockly.utils.dom.removeClass(htmlInput, "blocklyInvalidInput");
          Blockly.utils.aria.setState(
            htmlInput,
            Blockly.utils.aria.State.INVALID,
            false
          );
        }
      }
    }
    /** Updates the size of the field based on the text. */
    // eslint-disable-next-line @typescript-eslint/naming-convention
    updateSize_() {
      const constants = this.getConstants();
      if (!constants) throw Error("Constants not found");
      const nodes = this.textGroup.childNodes;
      let totalWidth = 0;
      let totalHeight = 0;
      for (let i = 0; i < nodes.length; i++) {
        const tspan = nodes[i];
        const textWidth = Blockly.utils.dom.getTextWidth(tspan);
        if (textWidth > totalWidth) {
          totalWidth = textWidth;
        }
        totalHeight += constants.FIELD_TEXT_HEIGHT + (i > 0 ? constants.FIELD_BORDER_RECT_Y_PADDING : 0);
      }
      if (this.isBeingEdited_) {
        const actualEditorLines = String(this.value_).split("\n");
        const dummyTextElement = Blockly.utils.dom.createSvgElement(
          Blockly.utils.Svg.TEXT,
          { class: "blocklyText blocklyMultilineText" }
        );
        for (let i = 0; i < actualEditorLines.length; i++) {
          if (actualEditorLines[i].length > this.maxDisplayLength) {
            actualEditorLines[i] = actualEditorLines[i].substring(
              0,
              this.maxDisplayLength
            );
          }
          dummyTextElement.textContent = actualEditorLines[i];
          const lineWidth = Blockly.utils.dom.getTextWidth(dummyTextElement);
          if (lineWidth > totalWidth) {
            totalWidth = lineWidth;
          }
        }
        const htmlInput = this.htmlInput_;
        const scrollbarWidth = htmlInput.offsetWidth - htmlInput.clientWidth;
        totalWidth += scrollbarWidth;
        if (_FieldMultilineInput.showHint) {
          totalHeight += constants.FIELD_TEXT_HEIGHT + constants.FIELD_BORDER_RECT_Y_PADDING;
        }
      }
      if (this.borderRect_) {
        totalHeight += constants.FIELD_BORDER_RECT_Y_PADDING * 2;
        totalWidth += constants.FIELD_BORDER_RECT_X_PADDING * 2 + 1;
      }
      if (this.isBeingEdited_) {
        totalWidth = Math.max(totalWidth, _FieldMultilineInput.EDITOR_MIN_WIDTH);
        if (_FieldMultilineInput.showHint && this.hintElement?.isConnected) {
          const scale = this.workspace_.getScale();
          if (!this.cachedHintWidth || this.cachedHintWidth.scale !== scale) {
            this.hintElement.style.width = "max-content";
            const widthPx = this.hintElement.offsetWidth;
            this.hintElement.style.width = "";
            if (widthPx > 0) this.cachedHintWidth = { scale, widthPx };
          }
          if (this.cachedHintWidth) {
            totalWidth = Math.max(
              totalWidth,
              this.cachedHintWidth.widthPx / scale
            );
          }
        }
      }
      if (this.borderRect_) {
        this.borderRect_.setAttribute("width", `${totalWidth}`);
        this.borderRect_.setAttribute("height", `${totalHeight}`);
      }
      this.size_.width = totalWidth;
      this.size_.height = totalHeight;
      this.positionBorderRect_();
    }
    /**
     * Show the inline free-text editor on top of the text.
     * Overrides the default behaviour to force rerender in order to
     * correct block size, based on editor text.
     *
     * @param e Optional mouse event that triggered the field to open, or
     *     undefined if triggered programmatically.
     * @param quietInput True if editor should be created without focus.
     *     Defaults to false.
     */
    // eslint-disable-next-line @typescript-eslint/naming-convention
    showEditor_(e, quietInput) {
      super.showEditor_(e, quietInput);
      this.forceRerender();
    }
    /**
     * Create the text input editor widget.
     *
     * @returns The newly created text input editor.
     */
    // eslint-disable-next-line @typescript-eslint/naming-convention
    widgetCreate_() {
      const div = Blockly.WidgetDiv.getDiv();
      const scale = this.workspace_.getScale();
      const constants = this.getConstants();
      if (!constants) throw Error("Constants not found");
      const htmlInput = document.createElement("textarea");
      htmlInput.className = "blocklyHtmlInput blocklyHtmlTextAreaInput";
      htmlInput.setAttribute("spellcheck", String(this.spellcheck_));
      const fontSize = constants.FIELD_TEXT_FONTSIZE * scale + "pt";
      div.style.fontSize = fontSize;
      htmlInput.style.fontSize = fontSize;
      const borderRadius = Blockly.FieldTextInput.BORDERRADIUS * scale + "px";
      htmlInput.style.borderRadius = borderRadius;
      const paddingX = constants.FIELD_BORDER_RECT_X_PADDING * scale;
      const paddingY = constants.FIELD_BORDER_RECT_Y_PADDING * scale / 2;
      const lineHeight = constants.FIELD_TEXT_HEIGHT + constants.FIELD_BORDER_RECT_Y_PADDING;
      const hintHeightPx = Math.ceil(lineHeight * scale);
      const paddingBottomPx = _FieldMultilineInput.showHint ? paddingY + hintHeightPx : paddingY;
      htmlInput.style.padding = `${paddingY}px ${paddingX}px ${paddingBottomPx}px ${paddingX}px`;
      htmlInput.style.lineHeight = lineHeight * scale + "px";
      div.appendChild(htmlInput);
      htmlInput.value = htmlInput.defaultValue = this.getEditorText_(this.value_);
      htmlInput.setAttribute("data-untyped-default-value", String(this.value_));
      htmlInput.setAttribute("data-old-value", "");
      if (Blockly.utils.userAgent.GECKO) {
        setTimeout(this.resizeEditor_.bind(this), 0);
      } else {
        this.resizeEditor_();
      }
      this.bindInputEvents_(htmlInput);
      if (_FieldMultilineInput.showHint) {
        this.hintElement = this.createHint(hintHeightPx);
        this.hintElement.style.fontFamily = constants.FIELD_TEXT_FONTFAMILY;
        div.appendChild(this.hintElement);
      }
      return htmlInput;
    }
    /**
     * Creates the keyboard hint bar shown at the bottom of the editor.
     *
     * Keys are rendered as keycaps (bordered boxes).
     *
     * @param heightPx The height of the hint bar in pixels.
     * @returns The hint bar element.
     */
    createHint(heightPx) {
      const shiftKey = "\u21E7";
      const enterKey = "\u23CE";
      const hint = document.createElement("div");
      hint.className = "blocklyMultilineHint";
      hint.setAttribute("aria-hidden", "true");
      hint.style.height = heightPx + "px";
      const enterGroup = document.createElement("div");
      enterGroup.className = "blocklyMultilineHintGroup";
      enterGroup.appendChild(this.createHintKeycap(enterKey));
      enterGroup.appendChild(this.createHintColon());
      enterGroup.appendChild(
        this.createHintLabel(
          _FieldMultilineInput.enterCommits ? "commit" : "newline"
        )
      );
      hint.appendChild(enterGroup);
      const modEnterGroup = document.createElement("div");
      modEnterGroup.className = "blocklyMultilineHintGroup";
      modEnterGroup.appendChild(this.createHintKeycap(shiftKey));
      modEnterGroup.appendChild(this.createHintKeycap(enterKey));
      modEnterGroup.appendChild(this.createHintColon());
      modEnterGroup.appendChild(
        this.createHintLabel(
          _FieldMultilineInput.enterCommits ? "newline" : "commit"
        )
      );
      hint.appendChild(modEnterGroup);
      return hint;
    }
    /**
     * Creates a colon separator element used between keycaps and the action icon.
     *
     * @returns The colon element.
     */
    createHintColon() {
      const colon = document.createElement("span");
      colon.className = "blocklyMultilineHintColon";
      colon.textContent = ":";
      return colon;
    }
    /**
     * Creates a keycap element displaying a single key label.
     *
     * @param label The key symbol to display.
     * @returns The keycap element.
     */
    createHintKeycap(label) {
      const key = document.createElement("span");
      key.className = "blocklyMultilineHintKey";
      key.textContent = label;
      return key;
    }
    /**
     * Creates a text label describing the result of a key action.
     *
     * Uses Blockly.Msg for i18n with hardcoded English fallbacks.
     *
     * @param type Either 'commit' or 'newline'.
     * @returns The label element.
     */
    createHintLabel(type) {
      const label = document.createElement("span");
      label.className = "blocklyMultilineHintLabel";
      label.textContent = type === "commit" ? Blockly.Msg["FIELD_MULTILINEINPUT_FINISH_EDITING"] || "Finish editing" : Blockly.Msg["FIELD_MULTILINEINPUT_NEW_LINE"] || "New line";
      return label;
    }
    /**
     * Sets the maxLines config for this field.
     *
     * @param maxLines Defines the maximum number of lines allowed, before
     *     scrolling functionality is enabled.
     */
    setMaxLines(maxLines) {
      if (typeof maxLines === "number" && maxLines > 0 && maxLines !== this.maxLines_) {
        this.maxLines_ = maxLines;
        this.forceRerender();
      }
    }
    /**
     * Returns the maxLines config of this field.
     *
     * @returns The maxLines config value.
     */
    getMaxLines() {
      return this.maxLines_;
    }
    /**
     * Handle key down to the editor.
     *
     * Enter commits the value and closes the editor (matching FieldTextInput).
     * Shift+Enter inserts a newline at the cursor.
     * All other keys are handled by the parent class (Escape reverts, Tab navigates).
     *
     * @param e Keyboard event.
     */
    // eslint-disable-next-line @typescript-eslint/naming-convention
    onHtmlInputKeyDown_(e) {
      if (e.key === "Enter") {
        if (e.isComposing) {
          return;
        }
        const shiftPressed = e.shiftKey;
        const shouldCommit = _FieldMultilineInput.enterCommits ? !shiftPressed : shiftPressed;
        if (shouldCommit) {
          super.onHtmlInputKeyDown_(e);
        } else {
          this.insertNewline();
          e.preventDefault();
          e.stopPropagation();
        }
      } else {
        super.onHtmlInputKeyDown_(e);
      }
    }
    /**
     * Inserts a newline character at the current cursor position in the textarea.
     *
     * The browser's default Enter-key behavior inserts a newline, but
     * Shift+Enter has no default character-insertion action, so we handle it
     * manually here.  After splicing the character we dispatch an `input` event
     * to trigger Blockly's onHtmlInputChange handler (programmatic `.value`
     * assignment doesn't fire `input` on its own).
     */
    insertNewline() {
      const htmlInput = this.htmlInput_;
      if (!htmlInput) return;
      const start = htmlInput.selectionStart ?? htmlInput.value.length;
      const end = htmlInput.selectionEnd ?? start;
      htmlInput.value = htmlInput.value.substring(0, start) + "\n" + htmlInput.value.substring(end);
      htmlInput.selectionStart = htmlInput.selectionEnd = start + 1;
      htmlInput.dispatchEvent(new Event("input"));
    }
    /**
     * Construct a FieldMultilineInput from a JSON arg object,
     * dereferencing any string table references.
     *
     * @param options A JSON object with options (text, and spellcheck).
     * @returns The new field instance.
     * @nocollapse
     */
    static fromJson(options) {
      const text = Blockly.utils.parsing.replaceMessageReferences(options.text);
      return new this(text, void 0, options);
    }
  };
  /**
   * Minimum editor width (in SVG/workspace units) when the field is open.
   * Prevents narrow editors when the initial text is very short.
   */
  __publicField(_FieldMultilineInput, "EDITOR_MIN_WIDTH", 150);
  /** Whether pressing Enter commits the value (default) or inserts a newline. */
  __publicField(_FieldMultilineInput, "enterCommits", true);
  /** Whether to show the keyboard-shortcut hint bar in the editor. */
  __publicField(_FieldMultilineInput, "showHint", true);
  let FieldMultilineInput = _FieldMultilineInput;
  function registerFieldMultilineInput() {
    Blockly.fieldRegistry.register("field_multilinetext", FieldMultilineInput);
  }
  Blockly.Css.register(`
.blocklyHtmlTextAreaInput {
  font-family: monospace;
  resize: none;
  overflow: hidden;
  height: 100%;
  text-align: left;
}

.blocklyHtmlTextAreaInputOverflowedY {
  overflow-y: scroll;
}

.blocklyMultilineHint {
  position: absolute;
  bottom: 0;
  left: 0;
  width: 100%;
  display: flex;
  justify-content: space-around;
  align-items: center;
  padding: 0 4px;
  box-sizing: border-box;
  font-size: 0.85em;
  color: rgba(0, 0, 0, 0.6);
  background-color: white;
  border-top: 1px solid rgba(0, 0, 0, 0.15);
  border-radius: 0 0 4px 4px;
  user-select: none;
  pointer-events: none;
}

.blocklyMultilineHintGroup {
  display: inline-flex;
  align-items: center;
}

.blocklyMultilineHintKey {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.3em;
  height: 1.3em;
  padding: 0 0.25em;
  margin: 0 0.1em;
  border: 1px solid rgba(0, 0, 0, 0.35);
  border-radius: 3px;
  background-color: #f5f5f5;
  line-height: 1;
  box-sizing: border-box;
}

.blocklyMultilineHintColon {
  margin: 0 0.15em;
}

.blocklyMultilineHintLabel {
  white-space: nowrap;
}
`);
  return __toCommonJS(fml_exports);
})();
