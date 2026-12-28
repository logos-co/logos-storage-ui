#include "StorageBackend.h"
#include <QDateTime>
#include <QDebug>
#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QLocale>
#include <QNetworkProxyFactory>
#include <QSslSocket>

#ifndef STORAGE_UI_VERSION
#define STORAGE_UI_VERSION "unknown"
#endif

// StorageBackend is responsible for managing the interaction with the storage module.
// It is mocked in the QML.
// There are currently 2 ways to display debug information:
// - the first one is to log only in the console using qDebug/qWarning. This is basically
// for developers: entering a function, sending a command to the storage module...
// - the second one is to use the "debug" helper that logs both in the console and in a
// QString property that can be displayed in the UI. This is more for users to understand
// what is happening.
StorageBackend::StorageBackend(QObject* parent) : StorageBackendSimpleSource(parent), m_logos(nullptr) {
    qDebug() << "Initializing StorageBackend...";

    setStatus(Destroyed);
    setNatReachability("Unknown");
    setUiVersion(STORAGE_UI_VERSION);

    // Disable system proxy detection — it crashes in Nix/some Linux environments
    QNetworkProxyFactory::setUseSystemConfiguration(false);
}

void StorageBackend::onContextReady() {
    // ~StorageBackend still calls storage_module after modules() is destroyed.
    m_logos = new LogosModules(modules().api);
    setModuleVersion(m_logos->storage_module.moduleVersion());
    // The default data dir is in the module's folder: only the module knows it.
    setDefaultConfigJson(QString::fromUtf8(defaultConfig().toJson(QJsonDocument::Indented)));

    const QDir folder(QString::fromStdString(instancePersistencePath()));
    setSettingsLocation(QUrl::fromLocalFile(folder.filePath("settings.ini")));
}

LogosShutdown StorageBackend::aboutToUnload() { return LogosShutdown::Synchronous; }

StorageBackend::~StorageBackend() { m_logos = nullptr; }

void StorageBackend::reportError(const QString& message) {
    debug(message, "warning");
    emit error(message);
}

void StorageBackend::debug(const QString& log, const QString& level) {
    QString current = debugLogs();
    if (!current.isEmpty()) {
        current += "\n";
    }

    QString timestamp = QDateTime::currentDateTime().toString(Qt::ISODate);
    current += timestamp + ": " + log;

    setDebugLogs(current);

    if (level == "warning") {
        qWarning() << "StorageBackend: " << log;
    } else {
        qDebug() << "StorageBackend: " << log;
    }
}

void StorageBackend::init(QString configJson) {
    qDebug() << "StorageBackend::initStorage called";

    const QJsonDocument config = QJsonDocument::fromJson(configJson.toUtf8());
    if (!config.isObject()) {
        reportError("Failed to create the storage: invalid JSON config:" + configJson);
        emit initCompleted(false, "Failed to create the storage, invalid json config");
        return;
    }

    // The Storage Module persists it and drops it before the node.
    QJsonObject moduleConfig = config.object();

    const QString dataDir = moduleConfig.value("data-dir").toString();
    if (!dataDir.isEmpty()) {
        moduleConfig["data-dir"] = QDir::toNativeSeparators(dataDir);
    }

    const bool contextCreated =
        m_logos->storage_module.init(QString::fromUtf8(QJsonDocument(moduleConfig).toJson(QJsonDocument::Compact)));

    qDebug() << "StorageBackend::initStorage: init";

    // Check if the context already exists.
    // libstorageVersion will return false if the context is not created.
    const bool contextExists = m_logos->storage_module.libstorageVersion().success;

    // A node another consumer started (the package downloader) is already
    // initialised: attach to it.
    const bool attached = !contextCreated && contextExists;

    if (!contextCreated && !attached) {
        setStatus(Destroyed);
        reportError("Failed to init storage");
        emit initCompleted(false, "Failed to init storage");
        return;
    }

    m_attached = attached;

    const bool running = m_logos->storage_module.isRunning();

    setStatus(running ? Running : Stopped);
    setMixRunning(config.object().value("mix-enabled").toBool(false));

    m_userConfig = QJsonDocument();

    if (running) {
        fetchWidgetsData();
    }

    if (m_eventsSubscribed) {
        debug("new config is: " + configJson);
        emit initCompleted(true, QString());
        return;
    }

    if (!m_logos->storage_module.on("storageStart", [this](const QVariantList& data) {
            QJsonObject payload = QJsonDocument::fromJson(data[0].toString().toUtf8()).object();
            bool success = payload["success"].toBool();

            if (!success) {
                QString message = payload["message"].toString();
                setStatus(Stopped);

                emit startFailed(message);

                reportError("Failed to start Storage Module: " + message);
            } else {
                setStatus(Running);

                debug("Storage module started.");

                StorageBackend::fetchWidgetsData();

                emit startCompleted();
            }
        })) {
        qWarning() << "StorageWidget: failed to subscribe to storageStart events";
    }

    if (!m_logos->storage_module.on("storageStop", [this](const QVariantList& data) {
            QJsonObject payload = QJsonDocument::fromJson(data[0].toString().toUtf8()).object();
            bool success = payload["success"].toBool();

            if (!success) {
                setStatus(Running);

                QString message = payload["message"].toString();
                reportError("Failed to stop Storage module:" + message);
            } else {
                debug("Storage module stopped.");
                failPendingResolves("The node stopped.");

                QTimer::singleShot(0, this, [this]() {
                    LogosResult destroyResult = m_logos->storage_module.destroy();
                    if (!destroyResult.success) {
                        reportError("Error when trying to destroy stopped context: ");
                        setStatus(Stopped);
                    } else {
                        qDebug() << "StorageBackend: Storage module destroyed after stop.";
                        setStatus(Destroyed);
                    }
                    emit stopCompleted();
                });
                return;
            }

            emit stopCompleted();
        })) {
        qWarning() << "StorageWidget: failed to subscribe to storageStop events";
    }

    if (!m_logos->storage_module.on("storageUploadProgress", [this](const QVariantList& data) {
            QJsonObject payload = QJsonDocument::fromJson(data[0].toString().toUtf8()).object();
            bool success = payload["success"].toBool();

            if (!success) {
                QString message = payload["error"].toString();
                reportError("Failure during upload progress: " + message);
            } else {
                qint64 len = payload["bytes"].toInteger();
                emit uploadChunk(len);
            }
        })) {
        qWarning() << "StorageWidget: failed to subscribe to storageUploadProgress events";
    }

    if (!m_logos->storage_module.on("storageUploadDone", [this](const QVariantList& data) {
            QJsonObject payload = QJsonDocument::fromJson(data[0].toString().toUtf8()).object();
            bool success = payload["success"].toBool();

            if (!success) {
                QString message = payload["error"].toString();
                reportError("Failed to upload: " + message);
            } else {
                QString cid = payload["cid"].toString();
                emit uploadCompleted(cid);
                QMetaObject::invokeMethod(this, &StorageBackend::refreshSpace, Qt::QueuedConnection);
                QMetaObject::invokeMethod(this, &StorageBackend::downloadManifests, Qt::QueuedConnection);
            }
        })) {
        qWarning() << "StorageWidget: failed to subscribe to storageUploadDone events";
    }

    if (!m_logos->storage_module.on("storageDownloadProgress", [this](const QVariantList& data) {
            QJsonObject payload = QJsonDocument::fromJson(data[0].toString().toUtf8()).object();
            bool success = payload["success"].toBool();

            if (!success) {
                QString message = payload["error"].toString();
                emit downloadFailed(payload["sessionId"].toString(), message);
                reportError("Failure during download progress: " + message);
            } else {
                qint64 len = payload["bytes"].toInteger();
                emit downloadChunk(len);
            }
        })) {
        qWarning() << "StorageWidget: failed to subscribe to storageDownloadProgress events";
    }

    if (!m_logos->storage_module.on("storageDownloadDone", [this](const QVariantList& data) {
            QJsonObject payload = QJsonDocument::fromJson(data[0].toString().toUtf8()).object();
            bool success = payload["success"].toBool();

            if (!m_cancelledCid.isEmpty() && payload["sessionId"].toString() == m_cancelledCid) {
                QString cid = m_cancelledCid;
                m_cancelledCid.clear();

                if (!QFile::remove(m_downloadPath)) {
                    reportError("Download cancelled, but the partial file could not be removed: " + m_downloadPath);
                }

                emit downloadCancelled(cid);

                QMetaObject::invokeMethod(this, &StorageBackend::refreshSpace, Qt::QueuedConnection);

                debug("Download cancelled for cid " + cid);
                return;
            }

            if (!success) {
                QString message = payload["error"].toString();
                emit downloadFailed(payload["sessionId"].toString(), message);
                reportError("Failed to download: " + message);
            } else {
                // The download session id is the cid.
                QString cid = payload["sessionId"].toString();

                emit downloadCompleted(cid);

                QMetaObject::invokeMethod(this, &StorageBackend::refreshSpace, Qt::QueuedConnection);

                debug("Download completed for cid " + cid);
            }
        })) {
        qWarning() << "StorageWidget: failed to subscribe to storageDownloadDone events";
    }

    if (!m_logos->storage_module.on("storageDownloadManifestDone", [this](const QVariantList& data) {
            QJsonObject payload = QJsonDocument::fromJson(data[0].toString().toUtf8()).object();
            bool success = payload["success"].toBool();
            QString cid = payload["cid"].toString();

            if (!success) {
                QString message = payload["error"].toString();
                emit manifestFetchFailed(cid, message);
                reportError("Failed to fetch manifest: " + message);
            } else {
                debug("Manifest fetched for cid " + cid);
                QMetaObject::invokeMethod(this, &StorageBackend::downloadManifests, Qt::QueuedConnection);
            }
        })) {
        qWarning() << "StorageWidget: failed to subscribe to storageDownloadManifestDone events";
    }

    if (!m_logos->storage_module.on("storageRemoveDone", [this](const QVariantList& data) {
            QJsonObject payload = QJsonDocument::fromJson(data[0].toString().toUtf8()).object();
            bool success = payload["success"].toBool();
            QString cid = payload["cid"].toString();

            if (!success) {
                QString message = payload["error"].toString();
                emit removeFailed(cid, message);
                reportError("Failed to remove " + cid + ": " + message);
            } else {
                debug("Cid " + cid + " removed from local storage.");
                emit removeCompleted(cid);
                QMetaObject::invokeMethod(this, &StorageBackend::refreshSpace, Qt::QueuedConnection);
                QMetaObject::invokeMethod(this, &StorageBackend::downloadManifests, Qt::QueuedConnection);
            }
        })) {
        qWarning() << "StorageWidget: failed to subscribe to storageRemoveDone events";
    }

    if (!m_logos->storage_module.on("storageNamePublishDone", [this](const QVariantList& data) {
            QJsonObject payload = QJsonDocument::fromJson(data[0].toString().toUtf8()).object();
            bool success = payload["success"].toBool();
            QString label = payload["label"].toString();
            QString cid = payload["cid"].toString();

            if (!success) {
                QString message = payload["error"].toString();
                emit namePublishFailed(label, cid, message);
                reportError("Failed to publish the name " + label + ": " + message);
            } else {
                QString nameKey = payload["nameKey"].toString();
                debug("Name " + label + " published for cid " + cid + ", name key " + nameKey);
                emit namePublished(label, cid, nameKey);
                QMetaObject::invokeMethod(this, &StorageBackend::downloadNames, Qt::QueuedConnection);
            }
        })) {
        qWarning() << "StorageWidget: failed to subscribe to storageNamePublishDone events";
    }

    if (!m_logos->storage_module.on("storageNameResolveDone", [this](const QVariantList& data) {
            QJsonObject payload = QJsonDocument::fromJson(data[0].toString().toUtf8()).object();
            bool success = payload["success"].toBool();
            QString nameKey = payload["nameKey"].toString();

            if (!m_pendingResolves.contains(nameKey)) {
                qWarning() << "StorageBackend: no fetch waits for the name key" << nameKey;
                return;
            }
            const bool isPrivate = m_pendingResolves.take(nameKey);

            if (!success) {
                QString message = payload["error"].toString();
                emit nameResolveFailed(nameKey, message);
                reportError("Failed to resolve the name key " + nameKey + ": " + message);
                return;
            }

            QString cid = payload["cid"].toString();
            if (cid.isEmpty()) {
                const QString message = "No dataset is published under this name key.";
                emit nameResolveFailed(nameKey, message);
                reportError(message + " Name key: " + nameKey);
                return;
            }

            debug("Name key " + nameKey + " resolved to cid " + cid);
            emit nameResolved(nameKey, cid);
            QMetaObject::invokeMethod(
                this, [this, cid, isPrivate]() { downloadManifest(cid, isPrivate); }, Qt::QueuedConnection);
        })) {
        qWarning() << "StorageWidget: failed to subscribe to storageNameResolveDone events";
    }

    debug("new config is: " + configJson);
    m_eventsSubscribed = true;

    emit initCompleted(true, QString());
}

void StorageBackend::start() {
    qDebug() << "StorageBackend: start method called";

    if (status() != Stopped && status() != Destroyed) {
        debug("Cannot start the node while it is starting, running or stopping.");
        emit startFailed("The node is already starting, running or stopping.");
        return;
    }

    // AutoNAT has no verdict until the node has run for a while.
    setNatReachability("Unknown");

    // Another consumer (the package downloader) started the node: attach to it.
    if (m_logos->storage_module.isRunning()) {
        init(userConfig());

        // Double-check the internalstatus is Running after init, in case
        // the init call fails for some reason.
        if (status() == Running) {
            emit startCompleted();
        }

        return;
    }

    // A context takes one init: every start builds a new one, so the latest
    // config applies.
    if (status() == Stopped) {
        LogosResult result = m_logos->storage_module.destroy();

        if (!result.success) {
            reportError("Failed to destroy the context error=" + result.getError());
            emit startFailed("Failed to destroy the previous context.");
            return;
        }

        failPendingResolves("The node was destroyed.");
        setStatus(Destroyed);
    }

    init(userConfig());

    if (status() != Stopped) {
        debug("The Storage Module is not initialised properly.");
        emit startFailed("The Storage Module is not initialised properly.");
        return;
    }

    setStatus(Starting);
    debug("Starting Storage module...");

    auto result = m_logos->storage_module.start();

    if (!result) {
        if (m_attached) {
            // The other consumer is starting the node:
            // its storageStart event completes this start.
            debug("The node is busy, waiting for it to start.");
            return;
        }

        setStatus(Stopped);
        reportError("Failed to start storage");
        emit startFailed("Failed to start storage");
        return;
    }

    qDebug() << "StorageBackend: start command sent, waiting for events.";
}

void StorageBackend::stop() {
    qDebug() << "StorageBackend: stop method called";

    if (status() == Stopping) {
        debug("The Storage Module is already stopping.");
        return;
    }

    if (status() != Running) {
        debug("The Storage Module is not started.");
        emit stopCompleted();
        return;
    }

    setStatus(Stopping);
    debug("Stopping Storage module...");

    auto result = m_logos->storage_module.stop();

    if (!result.success) {
        setStatus(Running);
        reportError("Error when trying to stop: " + result.getError());
        return;
    }

    qDebug() << "StorageBackend: stop command sent, waiting for events.";
}

void StorageBackend::destroy() {
    qDebug() << "StorageBackend: destroy method called";

    if (status() == Destroyed) {
        qDebug() << "StorageBackend: Storage module context already destroyed.";
        return;
    }

    auto result = m_logos->storage_module.destroy();

    if (!result.success) {
        reportError("Error when trying to destroy: " + result.getError());
        return;
    }

    failPendingResolves("The node was destroyed.");
    setStatus(Destroyed);
    qDebug() << "StorageBackend: Storage module destroyed.";
}

void StorageBackend::logDebugInfo() {
    auto result = m_logos->storage_module.debug();

    if (!result.success) {
        reportError("Failed to get debug info: " + result.getError());
        return;
    }

    QVariantMap map = result.getMap();
    debug(QString::fromUtf8(QJsonDocument::fromVariant(map).toJson(QJsonDocument::Indented)));

    emit debugInfoUpdated(map);
}

void StorageBackend::refreshNodeStatus() {
    auto result = m_logos->storage_module.debug();

    // Polled every minute: a toast per failure would spam the user.
    if (!result.success) {
        qWarning() << "StorageBackend::refreshNodeStatus Failed to get debug info:" << result.getError();
        return;
    }

    QVariantMap info = result.getMap();

    QString reachability = info.value("nat").toMap().value("reachability").toString();

    // A /p2p-circuit address means that a relay server accepted the connection.
    if (reachability == "NotReachable" && info.value("addrs").toStringList().join(' ').contains("/p2p-circuit")) {
        reachability = "Relayed";
    }

    setNatReachability(reachability.isEmpty() ? QStringLiteral("Unknown") : reachability);

    QVariantList nodes = info.value("table").toMap().value("nodes").toList();
    const int peers = nodes.size();
    emit peersUpdated(peers);

    debug(QString("Peers: %1, NAT reachability: %2").arg(peers).arg(natReachability()));
}

void StorageBackend::uploadFile(QUrl url) {
    qDebug() << "StorageBackend: uploadFile called";

    if (!url.isLocalFile()) {
        reportError("The provided URL is not a local file.");
        return;
    }

    qint64 totalBytes = QFileInfo(url.toLocalFile()).size();
    debug(QString("Starting upload of file: %1 bytes").arg(totalBytes));
    emit uploadStarted(totalBytes);

    LogosResult result = m_logos->storage_module.uploadUrl(url.toLocalFile(), DEFAULT_CHUNK_SIZE, true);

    if (!result.success) {
        reportError("Failed to upload file:" + result.getError());
        return;
    }

    QString sessionId = result.value.value<QString>();

    qDebug() << "StorageBackend: uploadFile result =" << sessionId;
}

void StorageBackend::downloadFile(QString cid, QUrl url, qint64 totalBytes, bool isPrivate) {
    qDebug() << "StorageBackend: downloadFile called";

    if (!url.isLocalFile()) {
        emit downloadFailed(cid, "The provided URL is not a local file.");
        reportError("The provided URL is not a local file.");
        return;
    }

    QString filename = QFileInfo(url.toLocalFile()).fileName();

    debug(QString("Starting download of cid: %1, filename: %2, total: %3 bytes").arg(cid, filename).arg(totalBytes));

    m_downloadPath = url.toLocalFile();
    m_cancelledCid.clear();

    emit downloadStarted(cid, filename, totalBytes);

    LogosResult result =
        m_logos->storage_module.downloadToUrl(cid, url.toLocalFile(), false, DEFAULT_CHUNK_SIZE, isPrivate, !isPrivate);

    if (!result.success) {
        emit downloadFailed(cid, result.getError());
        reportError("Failed to download file:" + result.getError());
        return;
    }

    QString sessionId = result.value.value<QString>();

    qDebug() << "StorageBackend: downloadFile result =" << sessionId;
}

void StorageBackend::cancelDownload(QString cid) {
    qDebug() << "StorageBackend::cancelDownload called with cid=" << cid;

    // Set before the call: storageDownloadDone can arrive while it runs.
    m_cancelledCid = cid;

    LogosResult result = m_logos->storage_module.downloadCancel(cid);

    if (!result.success) {
        m_cancelledCid.clear();
        reportError("Failed to cancel the download: " + result.getError());
    }
}

void StorageBackend::exists(QString cid) {
    qDebug() << "StorageBackend::exists called";

    LogosResult result = m_logos->storage_module.exists(cid);

    if (!result.success) {
        reportError("StorageBackend::exists failed with error=" + result.getError());
        return;
    }

    debug("Does " + cid + " exists ? " + QVariant(result.getValue<bool>()).toString());
}

void StorageBackend::deleteFile(QString filePath) {
    qDebug() << "StorageBackend::deleteFile called with filePath=" << filePath;

    if (QFile::exists(filePath) && !QFile::remove(filePath)) {
        reportError("The file could not be deleted: " + filePath);
    }
}

void StorageBackend::remove(QString cid) {
    qDebug() << "StorageBackend::remove called with cid=" << cid;

    LogosResult result = m_logos->storage_module.remove(cid);
    if (!result.success) {
        reportError("Failed to remove " + cid + ": " + result.getError());
        return;
    }

    // The removal runs in the background: the outcome arrives later via the
    // "storageRemoveDone" event. Signal the start so the UI can show a pending
    // state.
    emit removeStarted(cid);
}

void StorageBackend::fetch(QString cid) {
    qDebug() << "StorageBackend::fetch called";

    LogosResult result = m_logos->storage_module.fetch(cid, false, true);

    if (!result.success) {
        reportError("Failed to fetch cid " + cid + ": " + result.getError());
        return;
    }

    debug("Cid " + cid + " fetched.");
}

void StorageBackend::publishName(QString label, QString cid) {
    qDebug() << "StorageBackend::publishName called with label=" << label << "cid=" << cid;

    // No seqnum: the node uses the current time.
    LogosResult result = m_logos->storage_module.namePublish(label, cid, std::nullopt);
    if (!result.success) {
        emit namePublishFailed(label, cid, result.getError());
        reportError("Failed to publish the name " + label + ": " + result.getError());
        return;
    }

    // The publish runs in the background: the outcome arrives later via the
    // "storageNamePublishDone" event.
    emit namePublishStarted(label, cid);
}

void StorageBackend::unpublishName(QString label) {
    qDebug() << "StorageBackend::unpublishName called with label=" << label;

    LogosResult result = m_logos->storage_module.nameStopPublishing(label);
    if (!result.success) {
        reportError("Failed to unpublish the name " + label + ": " + result.getError());
        return;
    }

    debug("Name " + label + " unpublished.");
    emit nameUnpublished(label);
    QMetaObject::invokeMethod(this, &StorageBackend::downloadNames, Qt::QueuedConnection);
}

void StorageBackend::downloadNames() {
    qDebug() << "StorageBackend::downloadNames called";

    LogosResult result = m_logos->storage_module.nameList();

    // A refresh, not a user action, like downloadManifests.
    if (!result.success) {
        qWarning() << "StorageBackend::downloadNames Failed to list names:" << result.getError();
        return;
    }

    emit namesUpdated(result.getList());
}

void StorageBackend::failPendingResolves(const QString& reason) {
    // A destroyed context sends no storageNameResolveDone.
    for (const QString& nameKey : m_pendingResolves.keys()) {
        emit nameResolveFailed(nameKey, reason);
    }
    m_pendingResolves.clear();
}

void StorageBackend::fetchManifestOrName(QString key, bool isPrivate) {
    qDebug() << "StorageBackend::fetchManifestOrName called with key=" << key << "isPrivate=" << isPrivate;

    key = key.trimmed();

    LogosResult isNameKey = m_logos->storage_module.isNameKey(key);
    if (!isNameKey.success) {
        reportError("Failed to check the key " + key + ": " + isNameKey.getError());
        return;
    }

    if (!isNameKey.getValue<bool>()) {
        downloadManifest(key, isPrivate);
        return;
    }

    if (m_pendingResolves.contains(key)) {
        debug("The name key " + key + " is already being resolved.");
        return;
    }

    m_pendingResolves.insert(key, isPrivate);

    LogosResult result = m_logos->storage_module.nameResolve(key);
    if (!result.success) {
        m_pendingResolves.remove(key);
        emit nameResolveFailed(key, result.getError());
        reportError("Failed to resolve the name key " + key + ": " + result.getError());
        return;
    }

    emit nameResolveStarted(key);
}

void StorageBackend::logVersion() {
    qDebug() << "StorageBackend::version called";

    LogosResult result = m_logos->storage_module.libstorageVersion();

    if (!result.success) {
        reportError("Failed to log version: " + result.getError());
        return;
    }

    debug("Logos Storage Module=" + m_logos->storage_module.moduleVersion());
    debug("Logos Storage Nim=" + result.getString().section('-', -1));
    debug("Logos Storage UI=" STORAGE_UI_VERSION);

    QString network = QJsonDocument::fromJson(userConfig().toUtf8()).object().value("network").toString();
    debug("Network=" + (network.isEmpty() ? QStringLiteral("custom") : network));
}

void StorageBackend::restartOnboarding() {
    qDebug() << "StorageBackend::restartOnboarding called";

    // The view owns onboardingCompleted (its QML Settings, in the host's
    // process); it clears it on this signal.
    emit onboardingRestarted();
}

void StorageBackend::logPeerId() {
    qDebug() << "StorageBackend::peerId called";

    LogosResult result = m_logos->storage_module.peerId();

    if (!result.success) {
        reportError("Failed to log peerId: " + result.getError());
        return;
    }

    debug("Peer ID: " + result.getString());
}

void StorageBackend::logSpr() {
    qDebug() << "StorageBackend::spr called";

    LogosResult result = m_logos->storage_module.spr();

    if (!result.success) {
        reportError("Failed to log spr: " + result.getError());
        return;
    }

    debug("SPR: " + result.getString());
}

void StorageBackend::logDataDir() {
    qDebug() << "StorageBackend::dataDir called";

    LogosResult result = m_logos->storage_module.dataDir();

    if (!result.success) {
        reportError("Failed to log dataDir: " + result.getError());
        return;
    }

    debug("Data dir: " + result.getString());
}

void StorageBackend::downloadManifest(QString cid, bool isPrivate) {
    qDebug() << "StorageBackend::downloadManifest called with cid=" << cid << "isPrivate=" << isPrivate;

    LogosResult result = m_logos->storage_module.downloadManifest(cid, isPrivate, !isPrivate);

    if (!result.success) {
        reportError("Failed to fetch manifest cid " + cid + ": " + result.getError());
        return;
    }

    // The fetch runs in the background: the manifest arrives later via the
    // "storageDownloadManifestDone" event. Signal the start so the UI can show
    // a pending row.
    emit manifestFetchStarted(cid, isPrivate);
}

void StorageBackend::downloadManifests() {
    qDebug() << "StorageBackend::downloadManifests called";

    LogosResult result = m_logos->storage_module.manifests();

    // A refresh, not a user action: the module call times out after a second
    // and a busy node is enough to miss it.
    if (!result.success) {
        qWarning() << "StorageBackend::downloadManifests Failed to list manifests:" << result.getError();
        return;
    }

    emit manifestsUpdated(result.getList());
}

void StorageBackend::refreshSpace() {
    qDebug() << "StorageBackend::refreshSpace called";

    LogosResult result = m_logos->storage_module.space();

    if (!result.success) {
        reportError("Failed to refresh space: " + result.getError());
        return;
    }

    const qlonglong total = result.getValue<qlonglong>("quotaMaxBytes");
    const qlonglong used =
        result.getValue<qlonglong>("quotaUsedBytes") + result.getValue<qlonglong>("quotaReservedBytes");

    emit spaceUpdated(total, used);
}

void StorageBackend::updateUserConfig(QString configJsonStr) {
    qDebug() << "StorageBackend::updateUserConfig";

    QJsonDocument config = QJsonDocument::fromJson(configJsonStr.toUtf8());
    if (config.isNull()) {
        reportError("Invalid json config" + configJsonStr);
        return;
    }

    m_userConfig = config;
    debug("Config updated, applied on the next start");
}

QJsonDocument StorageBackend::defaultConfig() {
    QJsonDocument doc = QJsonDocument();
    QJsonObject obj = doc.object();

    const LogosResult result = m_logos->storage_module.loadConfigOrDefault();

    if (result.success) {
        const QJsonObject saved = QJsonDocument::fromJson(result.getString().toUtf8()).object();
        obj["data-dir"] = saved.value("data-dir");
        // insert() adds no key when the module gives no log-file.
        obj.insert("log-file", saved.value("log-file"));
    } else {
        // Without data-dir, the module puts the data in its folder on init.
        // The start reports the same error to the user.
        debug("Failed to load the default data dir: " + result.getError(), "warning");
    }

    // Define defaults here to make it visible on the UI
    obj["listen-port"] = DEFAULT_LISTEN_PORT;
    obj["nat-schedule-interval"] = DEFAULT_NAT_SCHEDULE_INTERVAL;
    obj["mix-enabled"] = true;
    obj["network"] = DEFAULT_NETWORK;

    return QJsonDocument(obj);
}

QString StorageBackend::userConfig() {
    if (!m_userConfig.isNull()) {
        return QString::fromUtf8(m_userConfig.toJson(QJsonDocument::Compact));
    }

    const LogosResult result = m_logos->storage_module.loadConfigOrDefault();

    if (!result.success) {
        reportError("Failed to load the config: " + result.getError());
        return QString();
    }

    return result.getString();
}

void StorageBackend::fetchWidgetsData() {
    QMetaObject::invokeMethod(this, &StorageBackend::refreshNodeStatus, Qt::QueuedConnection);
    QMetaObject::invokeMethod(this, &StorageBackend::refreshSpace, Qt::QueuedConnection);
    QMetaObject::invokeMethod(this, &StorageBackend::downloadManifests, Qt::QueuedConnection);
    QMetaObject::invokeMethod(this, &StorageBackend::downloadNames, Qt::QueuedConnection);
}

QString StorageBackend::getUserConfig() {
    qDebug() << "StorageBackend::getUserConfig called.";

    return userConfig();
}

QString StorageBackend::getNodeConfig() {
    qDebug() << "StorageBackend::getNodeConfig called.";

    LogosResult result = m_logos->storage_module.nodeConfig();

    if (!result.success) {
        qDebug() << "StorageBackend::getNodeConfig no node config:" << result.getError();
        return QString();
    }

    LogosResult network = m_logos->storage_module.network();

    if (!network.success) {
        qDebug() << "StorageBackend::getNodeConfig no network:" << network.getError();
        return QString();
    }

    QJsonObject config = QJsonDocument::fromJson(result.getString().toUtf8()).object();
    config["network"] = network.getString();

    return QString::fromUtf8(QJsonDocument(config).toJson(QJsonDocument::Compact));
}
