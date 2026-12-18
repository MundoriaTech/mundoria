import 'package:flutter/foundation.dart';
import 'package:flutter_stripe/flutter_stripe.dart';
import 'package:url_launcher/url_launcher.dart';

import 'config.dart';

bool stripeSheetClosed(Object error) => error is StripeException;

Future<void> openExternalUrl(String url) async {
  final uri = Uri.parse(url);
  final opened = await launchUrl(uri, mode: LaunchMode.externalApplication);
  if (!opened) {
    throw StateError('Could not open $url');
  }
}

String paymentIntentIdFromSecret(String clientSecret) {
  const marker = '_secret_';
  final index = clientSecret.indexOf(marker);
  if (index <= 0) {
    throw StateError('The payment reference was missing.');
  }
  return clientSecret.substring(0, index);
}

String? _stringField(Map body, List<String> keys) {
  for (final key in keys) {
    final value = body[key];
    if (value is String && value.isNotEmpty) return value;
  }
  return null;
}

/// Presents the Stripe sheet for an intent the Mundoria API already created.
Future<String> confirmApiPayment(Map body) {
  final secret = _stringField(body, ['clientSecret', 'client_secret']);
  if (secret == null) {
    throw StateError('Payment could not be started.');
  }
  final id = _stringField(body, ['paymentIntentId', 'payment_intent_id']) ??
      paymentIntentIdFromSecret(secret);
  return confirmPaymentIntent(clientSecret: secret, paymentIntentId: id);
}

/// Confirms a Stripe PaymentIntent that the Mundoria API already created.
Future<String> confirmPaymentIntent({
  required String clientSecret,
  required String paymentIntentId,
}) async {
  const key = MundoriaConfig.stripePublishableKey;
  if (key.isEmpty) {
    throw StateError(
      'This build is missing STRIPE_PUBLISHABLE_KEY, so the card hold cannot be confirmed here.',
    );
  }
  Stripe.publishableKey = key;
  await Stripe.instance.applySettings();
  await Stripe.instance.initPaymentSheet(
    paymentSheetParameters: SetupPaymentSheetParameters(
      paymentIntentClientSecret: clientSecret,
      merchantDisplayName: 'Mundoria',
    ),
  );
  await Stripe.instance.presentPaymentSheet();
  return paymentIntentId;
}

/// Saves a card through the Stripe sheet for a SetupIntent the API created
/// (bookings hold the card now and charge after the clean).
Future<void> confirmSetupIntent({required String clientSecret}) async {
  const key = MundoriaConfig.stripePublishableKey;
  if (key.isEmpty) {
    throw StateError(
      'This build is missing STRIPE_PUBLISHABLE_KEY, so the card cannot be saved here.',
    );
  }
  Stripe.publishableKey = key;
  if (applePayAvailable) Stripe.merchantIdentifier = MundoriaConfig.appleMerchantId;
  await Stripe.instance.applySettings();
  await Stripe.instance.initPaymentSheet(
    paymentSheetParameters: SetupPaymentSheetParameters(
      setupIntentClientSecret: clientSecret,
      merchantDisplayName: 'Mundoria',
      // The sheet offers the phone's wallet above the card form.
      googlePay: googlePayAvailable
          ? PaymentSheetGooglePay(merchantCountryCode: 'GB', currencyCode: 'GBP', testEnv: key.startsWith('pk_test'))
          : null,
      applePay: applePayAvailable ? const PaymentSheetApplePay(merchantCountryCode: 'GB') : null,
    ),
  );
  await Stripe.instance.presentPaymentSheet();
}

/// Google Pay shows in the card sheet on Android phones.
bool get googlePayAvailable => !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

/// Apple Pay needs the merchant ID build setting (and the Xcode capability).
bool get applePayAvailable =>
    !kIsWeb && defaultTargetPlatform == TargetPlatform.iOS && MundoriaConfig.appleMerchantId.isNotEmpty;
