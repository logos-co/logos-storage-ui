#pragma once
#include "logos_api.h"
#include "logos_module_context.h"
#include "logos_sdk.h"
#include "rep_StorageBackend_source.h"
#include <QDir>
#include <QFile>
#include <QHash>
#include <QJsonArray>
#include <QJsonObject>
#include <QObject>
#include <QString>
#include <QStringList>
#include <QTimer>

static const int RET_OK = 0;
static const int RET_PROGRESS = 3;

static const int DEFAULT_LISTEN_PORT = 8500;
static const int DEFAULT_CHUNK_SIZE = 1024 * 64;

// AutoNAT rounds every two minutes is the node's own default, and a verdict
// takes several rounds: too slow for a user watching the dashboard.
static const QString DEFAULT_NAT_SCHEDULE_INTERVAL = "60s";

static const QString DEFAULT_NETWORK = "logos.test";

class StorageBackend : public StorageBackendSimpleSource, public LogosModuleContext {
    Q_OBJECT
  public:
    explicit StorageBackend(QObject* parent = nullptr);
    ~StorageBackend();

    // Called once modules() is ready.
    void onContextReady() override;

  public slots:
    // Init the Storage Module using the config json
    // passed in parameter.
    // It subscribes to events:
    // 1- storageStart
    // 2- storageStop
    // 3- storageUploadProgress
    // 4- storageUploadDone
    // 5- storageDownloadProgress
    // 6- storageDownloadProgress
    void init(QString configJson) override;

    // Init a new context with the user config, then start the node.
    void start() override;

    // Destroy the Storage Module
    void destroy() override;

    // Emit stopCompleted() on completion of it the module is not started
    void stop() override;

    // Log the raw node debug info
    void logDebugInfo() override;

    // Read the node debug info: NAT reachability and connected peers.
    // Emit peersUpdated(int peers)
    void refreshNodeStatus() override;

    // Other log methods for debug
    void logDataDir() override;
    void logVersion() override;
    void restartOnboarding() override;
    void logSpr() override;
    void logPeerId() override;

    void exists(QString cid) override;
    void remove(QString cid) override;

    // Delete a file of the download folder
    void deleteFile(QString filePath) override;

    // Fetch a cid in background
    void fetch(QString cid) override;

    // Share the dataset cid under the label.
    // Emit namePublishStarted, then namePublished or namePublishFailed
    // on storageNamePublishDone.
    void publishName(QString label, QString cid) override;

    // Stop advertising the name of the label.
    // Emit nameUnpublished on success.
    void unpublishName(QString label) override;

    // List the names the node publishes
    // Emit namesUpdated
    void downloadNames() override;

    // The key is a name key or a dataset cid.
    // A dataset cid is fetched at once. A name key is resolved first:
    // emit nameResolveStarted, then nameResolved and manifestFetchStarted,
    // or nameResolveFailed.
    void fetchManifestOrName(QString key, bool isPrivate) override;

    // Upload a file from the url
    // Emit uploadStarted(totalBytes) when the upload begins
    // Emit uploadChunk(len) on each storageUploadProgress event
    // Emit uploadCompleted(cid) on storageUploadDone
    void uploadFile(QUrl url) override;

    // Upload a file from the url
    // Emit downloadStarted(cid, filename, totalBytes) when download begins
    // Emit downloadChunk(len) on each storageDownloadProgress event
    // Emit downloadCompleted(cid) on storageDownloadDone
    // Emit downloadFailed(cid, error) when the download fails
    // A private download goes over Mix and is not advertised.
    void downloadFile(QString cid, QUrl url, qint64 totalBytes, bool isPrivate) override;

    // Cancel the running download of the cid and remove its partial file
    // Emit downloadCancelled(cid) on storageDownloadDone
    void cancelDownload(QString cid) override;

    // Emit manifestsUpdated
    // A private fetch goes over Mix and is not advertised.
    void downloadManifest(QString cid, bool isPrivate) override;

    // Download all the manifests and notify
    // Emit manifestsUpdated
    void downloadManifests() override;

    // Call space from the Storage Module
    // Emit spaceUpdated to refresh the widget
    void refreshSpace() override;

    // Keep the user config passed in parameter for the next start,
    // whose init persists it through the Storage Module.
    void updateUserConfig(QString configJson) override;

    // Get the content of the user config file
    QString getUserConfig() override;

    QString getNodeConfig() override;

    // Fetch multiple data for the widgets: manifests, debug..
    void fetchWidgetsData() override;

  protected:
    // Leaves the shared node running.
    LogosShutdown aboutToUnload() override;

  private:
    // Provide a default config for onboarding
    QJsonDocument defaultConfig();

    // The config set by updateUserConfig, else the one the module persisted,
    // migrated by the module.
    QString userConfig();

    // Display debug (or message) in the terminal and
    // add it to the debugLogs to make it accessible
    // from the debug panel.
    // Default level is debug, can be "warning" to display warning
    // messages.
    void debug(const QString& log, const QString& level = "debug");

    // Display log and add it to debugLogs
    // Emit error(message)
    void reportError(const QString& message);

    // Emit nameResolveFailed for every name key still resolving, then forget them.
    void failPendingResolves(const QString& reason);

    LogosModules* m_logos;

    bool m_eventsSubscribed = false;

    // Config saved by the user, applied on the next start.
    QJsonDocument m_userConfig;

    // The context was created by another consumer (the package downloader).
    bool m_attached = false;

    // Destination of the running download.
    QString m_downloadPath;

    // Cid of the cancelled download, until its storageDownloadDone arrives.
    QString m_cancelledCid;

    // Keys waiting for storageNameResolveDone, with the isPrivate of their fetch.
    QHash<QString, bool> m_pendingResolves;
};
