import 'dart:convert';

import 'package:http/http.dart' as http;

import 'config.dart';
import 'session.dart';

class MundoriaApiException implements Exception {
  MundoriaApiException(this.message);
  final String message;

  @override
  String toString() => message;
}

class MundoriaApi {
  MundoriaApi(this.session);

  final MundoriaSession session;

  Future<dynamic> get(String path) => _send('GET', path);

  /// For public endpoints that also work before sign-in (prices, address
  /// search). Sends the sign-in when there is one.
  Future<dynamic> getPublic(String path) async {
    final token = session.client.auth.currentSession?.accessToken;
    final response = await http.get(
      Uri.parse('${MundoriaConfig.apiBase}$path'),
      headers: {if (token != null) 'authorization': 'Bearer $token'},
    );
    _throwIfNeeded(response);
    if (response.body.isEmpty) return {};
    return jsonDecode(response.body);
  }

  /// POST that works signed in or out (e.g. callback requests).
  Future<dynamic> postPublic(String path, Map<String, dynamic> body) async {
    final token = session.client.auth.currentSession?.accessToken;
    final response = await http.post(
      Uri.parse('${MundoriaConfig.apiBase}$path'),
      headers: {'content-type': 'application/json', if (token != null) 'authorization': 'Bearer $token'},
      body: jsonEncode(body),
    );
    _throwIfNeeded(response);
    if (response.body.isEmpty) return {};
    return jsonDecode(response.body);
  }

  Future<dynamic> post(String path, [Map<String, dynamic>? body]) =>
      _send('POST', path, body);

  Future<dynamic> patch(String path, [Map<String, dynamic>? body]) =>
      _send('PATCH', path, body);

  Future<dynamic> delete(String path) => _send('DELETE', path);

  /// Creates the account. Customers can sign in straight away; cleaners get
  /// `requiresEmailOtp: true` and must enter the emailed code
  /// ([verifySignupCode]) before the account exists.
  Future<Map<String, dynamic>> signUp({
    required String fullName,
    required String email,
    required String password,
    required String role,
    String? phone,
    String? gender,
    String? referralCode,
    bool marketingOptIn = false,
  }) async {
    final response = await http.post(
      Uri.parse('${MundoriaConfig.apiBase}/api/auth/signup'),
      headers: const {'content-type': 'application/json'},
      body: jsonEncode({
        'email': email.trim(),
        'full_name': fullName.trim(),
        'password': password,
        'phone': phone?.trim() ?? '',
        'role': role,
        'marketing_opt_in': marketingOptIn,
        if (gender != null) 'gender': gender,
        if (referralCode != null && referralCode.trim().isNotEmpty)
          'referral_code': referralCode.trim(),
      }),
    );
    _throwIfNeeded(response);
    return _jsonMap(response.body);
  }

  /// Cleaners: the 6-digit code from the sign-up email creates the account.
  Future<void> verifySignupCode({required String email, required String code}) async {
    final response = await http.post(
      Uri.parse('${MundoriaConfig.apiBase}/api/auth/signup/verify-otp'),
      headers: const {'content-type': 'application/json'},
      body: jsonEncode({'email': email.trim(), 'code': code.trim()}),
    );
    _throwIfNeeded(response);
  }

  /// Cleaners: email a fresh sign-up code.
  Future<void> resendSignupCode({required String email}) async {
    final response = await http.post(
      Uri.parse('${MundoriaConfig.apiBase}/api/auth/signup/resend-otp'),
      headers: const {'content-type': 'application/json'},
      body: jsonEncode({'email': email.trim()}),
    );
    _throwIfNeeded(response);
  }

  static Map<String, dynamic> _jsonMap(String body) {
    try {
      final decoded = jsonDecode(body);
      return decoded is Map<String, dynamic> ? decoded : <String, dynamic>{};
    } catch (_) {
      return <String, dynamic>{};
    }
  }

  /// Sends a Mundoria-branded password reset email via the web API (Resend).
  Future<void> forgotPassword({required String email}) async {
    final response = await http.post(
      Uri.parse('${MundoriaConfig.apiBase}/api/auth/forgot-password'),
      headers: const {'content-type': 'application/json'},
      body: jsonEncode({'email': email.trim()}),
    );
    _throwIfNeeded(response);
  }

  Future<dynamic> _send(
    String method,
    String path, [
    Map<String, dynamic>? body,
  ]) async {
    final token = session.client.auth.currentSession?.accessToken;
    if (token == null) {
      throw MundoriaApiException('Sign in again.');
    }
    final uri = Uri.parse('${MundoriaConfig.apiBase}$path');
    final headers = {
      'authorization': 'Bearer $token',
      'content-type': 'application/json',
    };
    final encoded = body == null ? null : jsonEncode(body);
    final http.Response response;
    switch (method) {
      case 'GET':
        response = await http.get(uri, headers: headers);
      case 'PATCH':
        response = await http.patch(uri, headers: headers, body: encoded);
      case 'DELETE':
        response = await http.delete(uri, headers: headers);
      default:
        response = await http.post(uri, headers: headers, body: encoded);
    }
    _throwIfNeeded(response);
    if (response.body.isEmpty) return {};
    return jsonDecode(response.body);
  }

  void _throwIfNeeded(http.Response response) {
    if (response.statusCode < 400) return;
    String message = 'Something went wrong.';
    try {
      final decoded = jsonDecode(response.body);
      if (decoded is Map && decoded['error'] is String) {
        message = decoded['error'] as String;
      }
    } catch (_) {
      // Keep the fallback message.
    }
    throw MundoriaApiException(message);
  }
}
