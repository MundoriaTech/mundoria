import 'package:flutter_test/flutter_test.dart';
import 'package:mundoria_core/mundoria_core.dart';

void main() {
  test('older versions must update, equal or newer do not', () {
    expect(versionIsOlder('1.0.0', '1.0.1'), isTrue);
    expect(versionIsOlder('1.9.9', '2.0.0'), isTrue);
    expect(versionIsOlder('1.2.0', '1.10.0'), isTrue);
    expect(versionIsOlder('1.2.0', '1.2.0'), isFalse);
    expect(versionIsOlder('1.3.0+7', '1.2.9'), isFalse);
    expect(versionIsOlder('2.0', '1.9.9'), isFalse);
  });
}
