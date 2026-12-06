import React from 'react';
import {
  Text,
  StyleSheet,
  View,
  ScrollView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import colors from '../theme/colors';

const SUPERSCRIPT_MAP = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '-': '⁻', '+': '⁺',
};

/**
 * Format superscripts like ha^-1 or 10^9 into unicode ha⁻¹ or 10⁹
 */
function formatSuperscripts(str) {
  if (!str) return '';
  return str.replace(/\^([-+0-9]+)/g, (_, exp) => {
    return exp
      .split('')
      .map((c) => SUPERSCRIPT_MAP[c] || c)
      .join('');
  });
}

/**
 * Renders inline formatting: **bold**, *italic*, `code`, and superscripts
 */
function renderInline(rawText) {
  if (!rawText) return null;

  // Clean escaped asterisks/underscores and format superscripts
  let text = formatSuperscripts(
    rawText
      .replace(/\\\*/g, '*')
      .replace(/\\_/g, '_')
  );

  // Split tokens: **bold**, *italic*, `code`
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g);

  return parts.map((part, i) => {
    if (!part) return null;
    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return (
        <Text key={i} style={styles.bold}>
          {part.slice(2, -2)}
        </Text>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length >= 3) {
      return (
        <Text key={i} style={styles.italic}>
          {part.slice(1, -1)}
        </Text>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <Text key={i} style={styles.inlineCode}>
          {part.slice(1, -1)}
        </Text>
      );
    }
    return <Text key={i}>{part}</Text>;
  });
}

// ── Bulletproof Table Detection Helpers ─────────────────────────────────────
const isTableDivider = (line) => {
  const t = (line || '').trim();
  if (!t.includes('|') && !t.includes('-')) return false;
  // Must consist only of |, colons, whitespace, and dashes
  return /^[|\s:–—\u2212-]+$/.test(t) && /[-–—\u2212]{2,}/.test(t);
};

const isTableRow = (line) => {
  const t = (line || '').trim();
  if (!t.includes('|')) return false;
  if (isTableDivider(t)) return false;
  let parts = t.split('|');
  if (t.startsWith('|')) parts = parts.slice(1);
  if (t.endsWith('|')) parts = parts.slice(0, -1);
  return parts.length >= 2;
};

const parseTableCells = (line) => {
  const t = (line || '').trim();
  let parts = t.split('|');
  if (t.startsWith('|')) parts = parts.slice(1);
  if (t.endsWith('|')) parts = parts.slice(0, -1);
  return parts.map((c) => c.trim());
};

/**
 * Standard Normal Table with Real Grid Lines (Rows + Columns)
 */
function RenderTable({ headers, rows }) {
  const colCount = Math.max(headers.length, ...rows.map((r) => r.length));
  const isTwoCol = colCount === 2;

  return (
    <View style={styles.normalTableContainer}>
      {!isTwoCol && (
        <View style={styles.tableScrollHeader}>
          <Ionicons name="swap-horizontal-outline" size={13} color="#15803D" />
          <Text style={styles.tableScrollHeaderText}>
            Scroll horizontally to view all columns
          </Text>
        </View>
      )}

      <ScrollView
        horizontal={!isTwoCol}
        showsHorizontalScrollIndicator={!isTwoCol}
        nestedScrollEnabled={true}
        style={{ width: '100%' }}
      >
        <View
          style={[
            styles.normalTableBox,
            !isTwoCol && { minWidth: colCount * 145 },
          ]}
        >
          {/* Header Row */}
          <View style={styles.normalTableHeaderRow}>
            {headers.map((h, hIdx) => {
              const isLastCell = hIdx === colCount - 1;
              return (
                <View
                  key={hIdx}
                  style={[
                    styles.normalTableCell,
                    styles.normalTableHeaderCell,
                    isTwoCol && (hIdx === 0 ? styles.col2Left : styles.col2Right),
                    !isTwoCol && { width: 145 },
                    !isLastCell && styles.headerCellBorderRight,
                  ]}
                >
                  <Text style={styles.normalTableHeaderText}>
                    {h.trim()}
                  </Text>
                </View>
              );
            })}
          </View>

          {/* Data Rows */}
          {rows.map((row, rIdx) => {
            const isLastRow = rIdx === rows.length - 1;
            const isEven = rIdx % 2 === 0;
            return (
              <View
                key={rIdx}
                style={[
                  styles.normalTableRow,
                  isEven ? styles.rowEven : styles.rowOdd,
                  !isLastRow && styles.rowBorderBottom,
                ]}
              >
                {headers.map((_, cIdx) => {
                  const isLastCell = cIdx === colCount - 1;
                  const cellVal = row[cIdx] || '';
                  return (
                    <View
                      key={cIdx}
                      style={[
                        styles.normalTableCell,
                        isTwoCol && (cIdx === 0 ? styles.col2Left : styles.col2Right),
                        !isTwoCol && { width: 145 },
                        !isLastCell && styles.cellBorderRight,
                      ]}
                    >
                      <Text
                        style={[
                          styles.normalTableCellText,
                          cIdx === 0 && styles.firstColText,
                        ]}
                      >
                        {renderInline(cellVal)}
                      </Text>
                    </View>
                  );
                })}
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

/**
 * Main FormattedMessage Component
 */
export default function FormattedMessage({ text }) {
  if (!text) return null;

  // 1. Strip <think>...</think> reasoning blocks completely
  let mainText = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  // If there was an unclosed or trailing <think> tag
  if (/<think>/i.test(mainText)) {
    const thinkIndex = mainText.search(/<think>/i);
    const afterThink = mainText.slice(thinkIndex + 7);

    // Look for where final drafted response starts
    const draftBoundary = afterThink.search(/(?:\n#{1,3}\s|\n\*\*|Draft:|\n[^\x00-\x7F]{3,})/i);
    if (draftBoundary !== -1 && draftBoundary > 30) {
      mainText = afterThink.slice(draftBoundary).trim();
    } else {
      mainText = mainText.slice(0, thinkIndex).trim();
    }
  }

  // 2. Safety Fallback: If mainText is empty because whole message was wrapped in think
  if (!mainText.trim()) {
    const matchDraft = text.match(/(?:Draft:|\n#{1,3}\s|\n[^\x00-\x7F]{4,})([\s\S]*)/i);
    if (matchDraft && matchDraft[1] && matchDraft[1].trim().length > 20) {
      mainText = matchDraft[1].trim();
    } else {
      mainText = text.replace(/<\/?think>/gi, '').trim();
    }
  }

  const rawLines = mainText.split('\n');
  const blocks = [];
  let i = 0;

  while (i < rawLines.length) {
    const line = rawLines[i];
    const trimmed = line.trim();

    // Empty line / spacing
    if (!trimmed) {
      blocks.push({ type: 'space', key: `sp-${i}` });
      i++;
      continue;
    }

    // 1. Table Detection
    if (isTableRow(trimmed)) {
      let nextIdx = i + 1;
      while (nextIdx < rawLines.length && !rawLines[nextIdx].trim()) {
        nextIdx++;
      }
      if (nextIdx < rawLines.length && isTableDivider(rawLines[nextIdx])) {
        const headers = parseTableCells(trimmed);
        const rows = [];
        let rowIdx = nextIdx + 1;
        while (rowIdx < rawLines.length) {
          const nextLine = rawLines[rowIdx].trim();
          if (!nextLine) {
            let peekIdx = rowIdx + 1;
            while (peekIdx < rawLines.length && !rawLines[peekIdx].trim()) peekIdx++;
            if (peekIdx < rawLines.length && isTableRow(rawLines[peekIdx])) {
              rowIdx = peekIdx;
              continue;
            } else {
              break;
            }
          }
          if (isTableRow(nextLine)) {
            rows.push(parseTableCells(nextLine));
            rowIdx++;
          } else {
            break;
          }
        }

        blocks.push({
          type: 'table',
          key: `tbl-${i}`,
          headers,
          rows,
        });

        i = rowIdx;
        continue;
      }
    }

    // 2. Horizontal Divider (--- or *** or ___)
    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push({ type: 'divider', key: `hr-${i}` });
      i++;
      continue;
    }

    // 3. Headings
    if (trimmed.startsWith('#### ')) {
      blocks.push({ type: 'h4', text: trimmed.slice(5), key: `h4-${i}` });
      i++;
      continue;
    }
    if (trimmed.startsWith('### ')) {
      blocks.push({ type: 'h3', text: trimmed.slice(4), key: `h3-${i}` });
      i++;
      continue;
    }
    if (trimmed.startsWith('## ')) {
      blocks.push({ type: 'h2', text: trimmed.slice(3), key: `h2-${i}` });
      i++;
      continue;
    }
    if (trimmed.startsWith('# ')) {
      blocks.push({ type: 'h1', text: trimmed.slice(2), key: `h1-${i}` });
      i++;
      continue;
    }

    // 4. Checklist Items ([ ] or [x])
    if (/^\[([\sxX])\]\s+(.*)/.test(trimmed)) {
      const match = trimmed.match(/^\[([\sxX])\]\s+(.*)/);
      blocks.push({
        type: 'checklist',
        checked: match[1].toLowerCase() === 'x',
        text: match[2],
        key: `chk-${i}`,
      });
      i++;
      continue;
    }

    // 5. Section Header with Emoji or Bold (e.g. "🌾 Overview", "🔬 Symptoms", "**Treatment**")
    if (/^(?:[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]\s+)?\*\*[^*]+\*\*$/u.test(trimmed)) {
      blocks.push({
        type: 'section_header',
        text: trimmed.replace(/\*\*/g, ''),
        key: `sh-${i}`,
      });
      i++;
      continue;
    }
    if (/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]\s+[A-Za-z0-9&/\- ]{3,45}$/u.test(trimmed)) {
      blocks.push({
        type: 'section_header',
        text: trimmed,
        key: `sh-${i}`,
      });
      i++;
      continue;
    }

    // 6. Bullet lists (- , • , * )
    if (/^[-•*]\s+(.*)/.test(trimmed)) {
      const match = trimmed.match(/^[-•*]\s+(.*)/);
      blocks.push({
        type: 'bullet',
        text: match[1],
        key: `b-${i}`,
      });
      i++;
      continue;
    }

    // 7. Numbered lists (1. , 2. , etc.)
    if (/^(\d+[\.\)])\s+(.*)/.test(trimmed)) {
      const match = trimmed.match(/^(\d+[\.\)])\s+(.*)/);
      blocks.push({
        type: 'number',
        number: match[1],
        text: match[2],
        key: `num-${i}`,
      });
      i++;
      continue;
    }

    // 8. Normal paragraph
    blocks.push({
      type: 'p',
      text: trimmed,
      key: `p-${i}`,
    });
    i++;
  }

  return (
    <View style={styles.container}>
      {blocks.map((block) => {
        switch (block.type) {
          case 'space':
            return <View key={block.key} style={styles.spacer} />;

          case 'table':
            return (
              <RenderTable
                key={block.key}
                headers={block.headers}
                rows={block.rows}
              />
            );

          case 'divider':
            return <View key={block.key} style={styles.divider} />;

          case 'h1':
            return (
              <Text key={block.key} style={styles.h1}>
                {renderInline(block.text)}
              </Text>
            );

          case 'h2':
            return (
              <Text key={block.key} style={styles.h2}>
                {renderInline(block.text)}
              </Text>
            );

          case 'h3':
            return (
              <Text key={block.key} style={styles.h3}>
                {renderInline(block.text)}
              </Text>
            );

          case 'h4':
            return (
              <Text key={block.key} style={styles.h4}>
                {renderInline(block.text)}
              </Text>
            );

          case 'section_header':
            return (
              <View key={block.key} style={styles.sectionHeaderRow}>
                <Text style={styles.sectionHeaderText}>
                  {renderInline(block.text)}
                </Text>
              </View>
            );

          case 'checklist':
            return (
              <View key={block.key} style={styles.checkRow}>
                <Ionicons
                  name={block.checked ? 'checkbox' : 'square-outline'}
                  size={16}
                  color={block.checked ? '#15803D' : '#15803D'}
                  style={styles.checkIcon}
                />
                <Text style={styles.checkText}>{renderInline(block.text)}</Text>
              </View>
            );

          case 'bullet':
            return (
              <View key={block.key} style={styles.bulletRow}>
                <Text style={styles.bullet}>•</Text>
                <Text style={styles.bulletText}>{renderInline(block.text)}</Text>
              </View>
            );

          case 'number':
            return (
              <View key={block.key} style={styles.bulletRow}>
                <Text style={styles.bulletNumber}>{block.number}</Text>
                <Text style={styles.bulletText}>{renderInline(block.text)}</Text>
              </View>
            );

          case 'p':
          default:
            return (
              <Text key={block.key} style={styles.bodyText}>
                {renderInline(block.text)}
              </Text>
            );
        }
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  spacer: {
    height: 6,
  },
  divider: {
    height: 1,
    backgroundColor: '#E2E8F0',
    marginVertical: 12,
    width: '100%',
  },

  /* ── Typography & Headers ── */
  h1: {
    color: '#0F172A',
    fontSize: 18,
    fontWeight: '800',
    marginTop: 10,
    marginBottom: 4,
  },
  h2: {
    color: '#0F172A',
    fontSize: 16.5,
    fontWeight: '700',
    marginTop: 8,
    marginBottom: 4,
  },
  h3: {
    color: '#0F172A',
    fontSize: 15,
    fontWeight: '700',
    marginTop: 7,
    marginBottom: 4,
  },
  h4: {
    color: '#334155',
    fontSize: 14,
    fontWeight: '600',
    marginTop: 6,
    marginBottom: 3,
  },
  sectionHeaderRow: {
    marginTop: 12,
    marginBottom: 5,
  },
  sectionHeaderText: {
    fontSize: 15.5,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.1,
  },

  /* ── Paragraph & Inline ── */
  bodyText: {
    color: '#1E293B',
    fontSize: 14.5,
    lineHeight: 22,
    marginBottom: 4,
  },
  bold: {
    fontWeight: '700',
    color: '#0F172A',
  },
  italic: {
    fontStyle: 'italic',
    color: '#15803D',
  },
  inlineCode: {
    backgroundColor: '#F1F5F9',
    color: '#BE185D',
    fontSize: 12,
    paddingHorizontal: 4,
    borderRadius: 4,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },

  /* ── Lists & Checklists ── */
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingLeft: 2,
    marginBottom: 4,
  },
  bullet: {
    color: '#15803D',
    fontSize: 15,
    marginRight: 8,
    marginTop: 2,
  },
  bulletNumber: {
    color: '#15803D',
    fontSize: 13.5,
    fontWeight: '700',
    marginRight: 8,
    marginTop: 2,
    minWidth: 18,
  },
  bulletText: {
    flex: 1,
    color: '#1E293B',
    fontSize: 14.5,
    lineHeight: 22,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 6,
    paddingLeft: 2,
  },
  checkIcon: {
    marginRight: 8,
    marginTop: 3,
  },
  checkText: {
    flex: 1,
    color: '#1E293B',
    fontSize: 14,
    lineHeight: 21,
  },

  /* ── Standard Normal Table Styles (Real Grid Borders) ── */
  normalTableContainer: {
    marginVertical: 10,
    width: '100%',
  },
  normalTableBox: {
    borderWidth: 1.5,
    borderColor: '#94A3B8',
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
  },
  tableScrollHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F0FDF4',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 6,
    marginBottom: 6,
    alignSelf: 'flex-start',
  },
  tableScrollHeaderText: {
    fontSize: 11,
    color: '#15803D',
    fontWeight: '600',
  },
  normalTableHeaderRow: {
    flexDirection: 'row',
    backgroundColor: '#15803D',
    borderBottomWidth: 1.5,
    borderBottomColor: '#166534',
  },
  normalTableRow: {
    flexDirection: 'row',
  },
  normalTableCell: {
    paddingHorizontal: 10,
    paddingVertical: 9,
    justifyContent: 'center',
  },
  normalTableHeaderCell: {
    backgroundColor: '#15803D',
  },
  normalTableHeaderText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  normalTableCellText: {
    color: '#334155',
    fontSize: 13,
    lineHeight: 18.5,
  },
  firstColText: {
    fontWeight: '600',
    color: '#0F172A',
  },
  cellBorderRight: {
    borderRightWidth: 1,
    borderRightColor: '#E2E8F0',
  },
  headerCellBorderRight: {
    borderRightWidth: 1,
    borderRightColor: '#166534',
  },
  rowBorderBottom: {
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  rowEven: {
    backgroundColor: '#FFFFFF',
  },
  rowOdd: {
    backgroundColor: '#F8FAFC',
  },

  /* 2-Column specials */
  col2Left: {
    width: '35%',
  },
  col2Right: {
    flex: 1,
  },
});
