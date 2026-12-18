import 'package:flutter/material.dart';
import 'package:mundoria_core/mundoria_core.dart';

import '../data/models.dart';
import '../data/repo.dart';
import '../ui/editorial.dart';
import '../ui/widgets.dart';
import 'support.dart';

/// "46–49 — Help centre": the website's customer Help Centre articles,
/// searchable and grouped by topic, read in the app.
class HelpCentreScreen extends StatefulWidget {
  const HelpCentreScreen({super.key, required this.repo});

  final CustomerRepo repo;

  @override
  State<HelpCentreScreen> createState() => _HelpCentreScreenState();
}

class _HelpCentreScreenState extends State<HelpCentreScreen> {
  late Future<List<HelpArticle>> _future = widget.repo.helpArticles();
  final _search = TextEditingController();

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  static IconData _topicIcon(String topic) {
    final t = topic.toLowerCase();
    if (t.contains('book')) return Icons.event_available_outlined;
    if (t.contains('account')) return Icons.person_outline_rounded;
    if (t.contains('issue')) return Icons.report_gmailerrorred_outlined;
    if (t.contains('clean') || t.contains('service')) return Icons.cleaning_services_outlined;
    if (t.contains('pay')) return Icons.credit_card_rounded;
    return Icons.help_outline_rounded;
  }

  @override
  Widget build(BuildContext context) {
    return MPage(
      title: 'Help centre',
      children: [
        const MHeading('How can we help?', big: true),
        TextField(
          controller: _search,
          onChanged: (_) => setState(() {}),
          textInputAction: TextInputAction.search,
          decoration: const InputDecoration(hintText: 'Search help articles', prefixIcon: Icon(Icons.search_rounded)),
        ),
        const SizedBox(height: 16),
        FutureBuilder<List<HelpArticle>>(
          future: _future,
          builder: (context, snapshot) {
            if (snapshot.hasError) {
              return MErrorView(
                message: 'We couldn’t load the help centre. Check your connection and try again.',
                onRetry: () => setState(() => _future = widget.repo.helpArticles()),
              );
            }
            final articles = snapshot.data;
            if (articles == null) return const MLoading();
            final query = _search.text.trim().toLowerCase();
            if (query.isNotEmpty) {
              final words = query.split(RegExp(r'\s+'));
              final hits = articles.where((a) {
                final hay = '${a.title} ${a.summary} ${a.topic}'.toLowerCase();
                return words.every(hay.contains);
              }).toList();
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (hits.isEmpty)
                    const MInfoBox(text: 'No articles match that. Try other words, or contact us below.')
                  else
                    for (final a in hits) _ArticleRow(article: a, all: articles, repo: widget.repo),
                  _StillNeedHelp(repo: widget.repo),
                ],
              );
            }
            final topics = <String, List<HelpArticle>>{};
            for (final a in articles) {
              topics.putIfAbsent(a.topic, () => []).add(a);
            }
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const MSectionTitle('Browse by topic', top: 0),
                MArtGrid(
                  aspect: 1.35,
                  children: [
                    for (final entry in topics.entries)
                      Material(
                        color: MC.tile,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(MS.card)),
                        clipBehavior: Clip.antiAlias,
                        child: InkWell(
                          onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(
                            builder: (_) => HelpTopicScreen(repo: widget.repo, topic: entry.key, articles: entry.value, all: articles),
                          )),
                          child: Padding(
                            padding: const EdgeInsets.all(14),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Icon(_topicIcon(entry.key), color: MC.purple),
                                const Spacer(),
                                Text(entry.key, style: MT.cardTitle.copyWith(fontSize: 15), maxLines: 2, overflow: TextOverflow.ellipsis),
                                Text('${entry.value.length} articles', style: MT.caption),
                              ],
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
                if (articles.isNotEmpty) ...[
                  const MSectionTitle('Popular questions'),
                  for (final a in articles.take(5)) _ArticleRow(article: a, all: articles, repo: widget.repo),
                ],
                _StillNeedHelp(repo: widget.repo),
              ],
            );
          },
        ),
      ],
    );
  }
}

class HelpTopicScreen extends StatelessWidget {
  const HelpTopicScreen({super.key, required this.repo, required this.topic, required this.articles, required this.all});

  final CustomerRepo repo;
  final String topic;
  final List<HelpArticle> articles;
  final List<HelpArticle> all;

  @override
  Widget build(BuildContext context) {
    return MPage(
      title: 'Help centre',
      children: [
        MHeading(topic),
        for (final a in articles) _ArticleRow(article: a, all: all, repo: repo),
        _StillNeedHelp(repo: repo),
      ],
    );
  }
}

class HelpArticleScreen extends StatelessWidget {
  const HelpArticleScreen({super.key, required this.repo, required this.article, required this.all});

  final CustomerRepo repo;
  final HelpArticle article;
  final List<HelpArticle> all;

  @override
  Widget build(BuildContext context) {
    return MPage(
      title: article.topic,
      children: [
        MHeading(article.title, subtitle: article.summary.isEmpty ? null : article.summary),
        EditorialBody(
          article.body,
          onLink: (href) {
            // Links to other help articles open here, like the website's in-widget help.
            final slug = RegExp(r'/help/article/([^/?#]+)').firstMatch(href)?.group(1);
            if (slug == null) return false;
            final target = all.where((a) => a.slug == slug).firstOrNull;
            if (target == null) return false;
            Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => HelpArticleScreen(repo: repo, article: target, all: all)));
            return true;
          },
        ),
        const SizedBox(height: 8),
        _StillNeedHelp(repo: repo),
      ],
    );
  }
}

class _ArticleRow extends StatelessWidget {
  const _ArticleRow({required this.article, required this.all, required this.repo});

  final HelpArticle article;
  final List<HelpArticle> all;
  final CustomerRepo repo;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => HelpArticleScreen(repo: repo, article: article, all: all))),
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 14),
        decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: MC.divider))),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(article.title, style: MT.label.copyWith(color: MC.ink)),
                  if (article.summary.isNotEmpty) Text(article.summary, style: MT.caption, maxLines: 2, overflow: TextOverflow.ellipsis),
                ],
              ),
            ),
            const SizedBox(width: 8),
            const Icon(Icons.chevron_right_rounded, color: MC.ink),
          ],
        ),
      ),
    );
  }
}

class _StillNeedHelp extends StatelessWidget {
  const _StillNeedHelp({required this.repo});

  final CustomerRepo repo;

  @override
  Widget build(BuildContext context) {
    final signedIn = repo.session.profile != null;
    return Padding(
      padding: const EdgeInsets.only(top: 20),
      child: MCard(
        color: MC.porcelain,
        border: false,
        onTap: () => signedIn
            ? Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => SupportConversationScreen(repo: repo)))
            : openExternalUrl('${MundoriaConfig.apiBase}/contact'),
        child: MDetailRow(
          icon: Icons.support_agent_rounded,
          title: 'Still need help?',
          subtitle: signedIn ? 'Message the Mundoria team' : 'Contact the Mundoria team',
          padding: EdgeInsets.zero,
          trailing: const Icon(Icons.chevron_right_rounded, color: MC.ink),
        ),
      ),
    );
  }
}
