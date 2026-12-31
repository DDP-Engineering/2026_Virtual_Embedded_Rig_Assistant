# Bounded document byte protocol

## IPC

`docs.readBytes({workbenchId,path,offset,length,revision?})` requires a nonempty Display path identity,
a nonnegative safe integer offset, length 1..1048576, safe offset+length and no extra fields.
Response: `{workbenchId,path,displayPath,offset,size,data,revision?,lineEnds?}`; a request with `revision` gets both optional fields. `data` is base64 encoding of
exactly min(length,max(0,size-offset)) bytes; `size` is the unmodified physical file size.
The returned `path` is the stable opaque Display identity; displayPath is presentation only.
An offset at/past EOF returns empty data. Empty files are valid. All offsets count physical bytes,
never Unicode characters. Existing `docs.stat` properties remain unchanged, including folder
support for Properties; its ordinary-file `properties.size` is the original physical size.

## Confinement and consistency

WorkbenchService serializes the read with lifecycle operations and uses its owning folder,
independent of permission mode and additional-folder grants. Existing locateEntry syntax and
ordinary-ancestor checks admit ignored files but refuse folders, symlinks/junctions, traversal,
absolute paths and Windows aliases. The initial resolved root must equal the stored canonical
owning folder (case-insensitive on Windows), including when an ancestor has been redirected.
Capture the canonical root and file stat; open read-only
with O_NOFOLLOW where available and O_NONBLOCK to avoid a raced FIFO blocking. Before and after
bounded positional reads, recheck ordinary ancestors, canonical root/path, file kind, device,
inode, size, mtime and ctime against descriptor and initial state. No file writes or readFile.
INVALID covers invalid windows/unsafe sizes; DENIED covers initially disallowed paths;
NOT_FOUND covers missing sources; CONFLICT covers identity/metadata/canonical changes or an
unexpected short read. Permission failures map to DENIED, other I/O failures to INTERNAL.
The descriptor always closes. Metadata checks are best-effort filesystem identity checks,
not a filesystem snapshot or protection against a privileged actor restoring all metadata.

## Bounded byte windows

The host reader fetches the requested physical window with up to 64 KiB of context per side; allocation/read volume is bounded
independently of file size. EOF windows allocate/read no bytes. After all asynchronous work,
DisplayDocuments rechecks workbench generation/ownership and publishes the requested window's
original bytes. Byte length, physical offset and size are invariant.

## Verification

Focused shared/preload/router tests prove strict transport; real filesystem tests prove bounded
200MiB reads, ignored/binary/EOF behavior, links/outside aliases and descriptor race refusal.
Host tests cover opaque identities and close/switch invalidation. Native packaging
needs no proof of its own: the reader adds no packaging or native dependency.
