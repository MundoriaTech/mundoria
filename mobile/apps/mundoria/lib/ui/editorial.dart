import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:mundoria_core/mundoria_core.dart';

import 'widgets.dart';

/// Renders Help Centre / Mag text the way the website does
/// (lib/content/editorial.ts): "## " and "### " headings, "- " and "1. "
/// lists, "> " quotes and tips, "| a | b |" tables, "![alt](src)" images,
/// and **bold** and [links](href) inside lines.
class EditorialBody extends StatelessWidget {
  const EditorialBody(this.text, {super.key, this.onLink});

  final String text;

  /// Return true when the link was handled in the app (e.g. another help
  /// article); otherwise it opens in the browser.
  final bool Function(String href)? onLink;

  static String absolute(String href) => href.startsWith('/') ? '${MundoriaConfig.apiBase}$href' : href;

  @override
  Widget build(BuildContext context) {
    final children = <Widget>[];
    List<String> list = [];
    bool? ordered;
    List<List<String>> table = [];

    void flushList() {
      if (list.isEmpty) return;
      final items = list;
      final numbered = ordered == true;
      children.add(Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final (i, item) in items.indexed)
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    SizedBox(width: 22, child: Text(numbered ? '${i + 1}.' : '•', style: MT.body)),
                    Expanded(child: _inline(context, item)),
                  ],
                ),
              ),
          ],
        ),
      ));
      list = [];
      ordered = null;
    }

    void flushTable() {
      if (table.isEmpty) return;
      final rows = table.where((row) => !row.every((cell) => RegExp(r'^[-: ]+$').hasMatch(cell))).toList();
      if (rows.isNotEmpty) {
        final headers = rows.first;
        children.add(MCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (final row in rows.skip(1))
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 6),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      for (final (i, cell) in row.indexed)
                        i == 0
                            ? _inline(context, cell, style: MT.label)
                            : _inline(context, i < headers.length ? '${headers[i]}: $cell' : cell, style: MT.caption),
                    ],
                  ),
                ),
            ],
          ),
        ));
      }
      table = [];
    }

    void flushAll() {
      flushList();
      flushTable();
    }

    final image = RegExp(r'^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$');
    final numbered = RegExp(r'^\d+\.\s+(.*)$');
    for (final line in text.split('\n')) {
      final trimmed = line.trim();
      final img = image.firstMatch(line);
      final num = numbered.firstMatch(line);
      if (line.startsWith('## ')) {
        flushAll();
        children.add(Padding(padding: const EdgeInsets.only(top: 12, bottom: 8), child: Text(line.substring(3), style: MT.sectionTitle)));
      } else if (line.startsWith('### ')) {
        flushAll();
        children.add(Padding(padding: const EdgeInsets.only(top: 8, bottom: 6), child: Text(line.substring(4), style: MT.cardTitle)));
      } else if (img != null) {
        flushAll();
        children.add(Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              ClipRRect(
                borderRadius: BorderRadius.circular(MS.card),
                child: Image.network(absolute(img.group(2)!), fit: BoxFit.cover, errorBuilder: (_, __, ___) => const SizedBox.shrink()),
              ),
              if (img.group(3) != null) Padding(padding: const EdgeInsets.only(top: 4), child: Text(img.group(3)!, style: MT.caption)),
            ],
          ),
        ));
      } else if (line.startsWith('> ')) {
        flushAll();
        final raw = line.substring(2).trim();
        final tip = RegExp(r'^(\*\*)?(Pro Tip|Tip|Important):?', caseSensitive: false).hasMatch(raw);
        children.add(Container(
          margin: const EdgeInsets.only(bottom: 12),
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: tip ? MC.porcelain : Colors.white,
            borderRadius: BorderRadius.circular(MS.card),
            border: tip ? null : const Border(left: BorderSide(color: MC.lilac, width: 3)),
          ),
          child: _inline(context, tip ? raw.replaceAll('**', '') : raw),
        ));
      } else if (trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.length > 1) {
        flushList();
        table.add(trimmed.substring(1, trimmed.length - 1).split('|').map((c) => c.trim()).toList());
      } else if (line.startsWith('- ')) {
        flushTable();
        if (ordered == true) flushList();
        ordered = false;
        list.add(line.substring(2));
      } else if (num != null) {
        flushTable();
        if (ordered == false) flushList();
        ordered = true;
        list.add(num.group(1)!);
      } else if (trimmed.isEmpty) {
        flushAll();
      } else {
        flushAll();
        children.add(Padding(padding: const EdgeInsets.only(bottom: 12), child: _inline(context, line)));
      }
    }
    flushAll();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children);
  }

  Widget _inline(BuildContext context, String text, {TextStyle style = MT.body}) {
    final spans = <InlineSpan>[];
    final link = RegExp(r'\[([^\]]+)\]\(([^)]+)\)');
    var last = 0;
    void plain(String part) {
      final bold = RegExp(r'\*\*([^*]+)\*\*');
      var at = 0;
      for (final m in bold.allMatches(part)) {
        if (m.start > at) spans.add(TextSpan(text: part.substring(at, m.start)));
        spans.add(TextSpan(text: m.group(1), style: const TextStyle(fontWeight: FontWeight.w600, color: MC.plum)));
        at = m.end;
      }
      if (at < part.length) spans.add(TextSpan(text: part.substring(at)));
    }

    for (final m in link.allMatches(text)) {
      if (m.start > last) plain(text.substring(last, m.start));
      final href = m.group(2)!;
      spans.add(TextSpan(
        text: m.group(1),
        style: const TextStyle(fontWeight: FontWeight.w600, color: MC.purple),
        recognizer: TapGestureRecognizer()
          ..onTap = () {
            if (onLink?.call(href) == true) return;
            openExternalUrl(absolute(href));
          },
      ));
      last = m.end;
    }
    if (last < text.length) plain(text.substring(last));
    return Text.rich(TextSpan(style: style, children: spans));
  }
}
