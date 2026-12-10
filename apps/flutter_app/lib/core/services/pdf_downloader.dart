import 'dart:typed_data';
import 'pdf_downloader_stub.dart'
    if (dart.library.js_interop) 'pdf_downloader_web.dart'
    if (dart.library.io) 'pdf_downloader_io.dart';

Future<String> saveOrDownloadPdf({
  required Uint8List bytes,
  required String filename,
}) {
  return platformSaveOrDownloadPdf(bytes: bytes, filename: filename);
}
