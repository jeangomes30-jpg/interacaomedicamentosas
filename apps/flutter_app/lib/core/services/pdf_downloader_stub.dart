import 'dart:typed_data';

Future<String> platformSaveOrDownloadPdf({
  required Uint8List bytes,
  required String filename,
}) async {
  return 'Relatório PDF pronto (${bytes.length} bytes): $filename';
}
