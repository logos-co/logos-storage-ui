.pragma library

function formatBytes(bytes) {
    if (bytes <= 0)
        return "0 B"
    if (bytes < 1024)
        return bytes + " B"
    if (bytes < 1024 * 1024)
        return (bytes / 1024).toFixed(1) + " KB"
    if (bytes < 1024 * 1024 * 1024)
        return (bytes / (1024 * 1024)).toFixed(1) + " MB"
    return (bytes / (1024 * 1024 * 1024)).toFixed(2) + " GB"
}

// file:///home/me gives /home/me, and file:///C:/Users/me gives C:\Users\me.
function displayPath(url) {
    // In a URL, # and % are encoded: c%23 is the folder c#.
    const path = decodeURIComponent(url.toString().replace(/^file:\/\//, ""))
    const isWindowsPath = /^\/[A-Za-z]:/.test(path)
    return isWindowsPath ? path.slice(1).replace(/\//g, "\\") : path
}
