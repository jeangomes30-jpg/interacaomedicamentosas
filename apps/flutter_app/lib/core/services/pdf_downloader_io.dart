import 'dart:io';
import 'dart:typed_data';

Future<String> platformSaveOrDownloadPdf({
  required Uint8List bytes,
  required String filename,
}) async {
  final safeName = filename.replaceAll(RegExp(r'[^a-zA-Z0-9._-]'), '_');
  final file = File('${Directory.systemTemp.path}${Platform.pathSeparator}$safeName');
  await file.writeAsBytes(bytes, flush: true);
  return 'Relatório PDF salvo em: ${file.path}';
}
