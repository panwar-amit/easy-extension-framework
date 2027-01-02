# Installing an Easy Extension

The term ***Install*** refers to the onboarding of the code and configurations from the easy extension into your SAP Commerce Cloud runtime. Once installed, the extension's Groovy classes, Spring beans, properties, and data are active and available to the platform.

## Installation Task Chain

An installation executes the following tasks in sequence:

*Table 1 — Installation tasks and their applicability.*

| # | Task | Master Node | Other Nodes | Local Repository |
|---|---|:---:|:---:|:---:|
| 1 | Copy Extension | ✔ | — | — |
| 2 | Load Properties | ✔ | ✔ | ✔ |
| 3 | Load Type Models | ✔ | ✔ | ✔ |
| 4 | Load Easy Types | ✔ | ✔ | ✔ |
| 5 | Load Beans | ✔ | ✔ | ✔ |
| 6 | ImpEx Import | ✔ | — | ✔ |
| 7 | Load Init Script | ✔ | ✔ | ✔ |
| 8 | Synchronize with Blob Storage | ✔ | ✔ | — |
| 9 | Version Update | ✔ | — | ✔ |
| 10 | Update Backoffice Configuration | ✔ | ✔ | ✔ |

In a cluster, the other nodes start after the master node is done. If a task fails on the master node, the installation ends there and the other nodes do nothing.

```mermaid
%%{init: {'themeVariables': {'fontSize': '18px'}, 'flowchart': {'nodeSpacing': 55, 'rankSpacing': 75}}}%%
flowchart TD
	START(( )) --> COPY[Copy Extension]
	COPY --> PROPS[Load Properties]
	PROPS --> MODELS[Load Type Models]
	MODELS --> TYPES[Load Easy Types]
	TYPES --> BEANS[Load Beans]
	BEANS --> IMPEX[ImpEx Import]
	IMPEX --> INIT[Load Init Script]
	INIT --> SYNC_GW{Blob Storage<br/>enabled?}

	SYNC_GW -- Yes --> NODE_GW{Master or<br/>integration node?}
	NODE_GW -- Yes --> FORWARD[Forward Sync to<br/>Blob Storage]
	NODE_GW -- No --> BACKWARD[Backward Sync from<br/>Blob Storage]
	SYNC_GW -- No --> VERSION[Version Update]
	FORWARD --> VERSION
	BACKWARD --> VERSION

	VERSION --> BACKOFFICE[Update Backoffice<br/>Configuration]
	BACKOFFICE --> END(( ))

	style START fill:#000,color:#000,stroke:#000
	style END fill:#000,color:#000,stroke:#000,stroke-width:4px
	style SYNC_GW fill:#fff,stroke:#000,font-size:18px
	style NODE_GW fill:#fff,stroke:#000,font-size:18px
	style COPY fill:#ddeeff,stroke:#336699,font-size:18px
	style PROPS fill:#ddeeff,stroke:#336699,font-size:18px
	style MODELS fill:#ddeeff,stroke:#336699,font-size:18px
	style TYPES fill:#ddeeff,stroke:#336699,font-size:18px
	style BEANS fill:#ddeeff,stroke:#336699,font-size:18px
	style IMPEX fill:#ddeeff,stroke:#336699,font-size:18px
	style INIT fill:#ddeeff,stroke:#336699,font-size:18px
	style FORWARD fill:#ddeeff,stroke:#336699,font-size:18px
	style BACKWARD fill:#ddeeff,stroke:#336699,font-size:18px
	style VERSION fill:#ddeeff,stroke:#336699,font-size:18px
	style BACKOFFICE fill:#ddeeff,stroke:#336699,font-size:18px
```
<p align="center"><u>Figure 1 — Installation process.</u></p>


### 1. Copy Extension

Copies the extension files from the repository checkout directory into the active version slot (flip/flop directory). This task only runs on the master node and is skipped entirely for local repositories, since the files are already available on disk.

### 2. Load Properties

Reads the `easy.properties` file from the extension and injects all key-value pairs into the SAP Commerce configuration system at runtime. A history of loaded properties is maintained so they can be cleanly reverted on uninstallation. If the file does not exist, this task is silently skipped.

### 3. Load Type Models

Adds the extension's generated Groovy model classes (from the `gensrc`-equivalent directory) to the Easy Groovy class loader. This makes type-safe generated model classes available to all subsequent Groovy scripts within the extension.

### 4. Load Easy Types

Reads the `easytypes.json` file from the extension resources and creates or updates Easy Type definitions in the type system. The type system cache is invalidated after this step to ensure the new types are immediately visible. If no `easy-types.json` is present, the task is skipped.

### 5. Load Beans

Executes `EasyBeans.groovy` to register Spring beans dynamically into the SAP Commerce application context. The binding exposes all existing Spring beans by name, so the script can reference and wire them directly. The Groovy class loader used for this step is shared across all installed extensions.

When an extension is installed again or updated, every node compiles its classes again. Another installed extension that uses these classes keeps the old ones until it is installed again or the node is restarted. If the new version of an extension calls something new in another one, install the other one first.

The old classes leave the memory with one of the next garbage collections, when no bean and no thread uses them any more. The model classes of the previous version stay until the next installation. If an extension keeps old classes itself, for example in a static field of another class, in a thread or in a `ThreadLocal`, stop or clear that in the method `destroy` of a bean that implements `DisposableBean`.

### 6. ImpEx Import

Imports ImpEx scripts from the extension's install impex directory. This task is restricted to the master node and local repositories to avoid duplicate data imports in a clustered environment. If the impex directory does not exist, the task completes without error.

### 7. Load Init Script

Executes the Groovy script configured as the extension's `init` entry point (typically `Init.groovy`). A `GroovyScriptEngine` is created for the extension's source path and cached by extension ID and resolved path for performance. If no init script is configured or the file does not exist, the task is skipped.

### 8. Synchronize with Blob Storage

Applies only when Azure Blob Media Storage is the active media strategy. On the master/integration node, the installed extension files are pushed to Blob Storage after installation. On all other cluster nodes, the files are pulled from Blob Storage so every node has a consistent view of the installed extensions.

### 9. Version Update

Records the installation outcome in the extension model: copies the available revision metadata to the installed revision, updates the last-installed revision, sets the active flip/flop phase, and persists the content hash. This task runs only on the master node and local repositories.

### 10. Update Backoffice Configuration

First installs the widgets, perspectives and beans that the extension has for the Backoffice, then merges its Backoffice configuration and loads its labels. The running Backoffice is not restarted. If a widget has an error, the task fails before anything of the Backoffice is changed. See [Easy Backoffice](building-blocks/easy-backoffice.md).

## Prerequisites

Before installation begins, the framework validates the following:

- **Repository checked out** — for Git-based repositories, the repository must have been checked out locally. If the repository directory does not exist, installation is blocked.
- **Easy version compatibility** — the extension's declared `easyVersion` must be compatible with the installed Easy Extension Framework version.
- **EASY dependency extensions installed** — all extensions declared as `EASY` dependencies (in the `requires` map) must already be installed. The error message identifies the missing dependency by `groupId:extensionId`.
- **Commerce extension dependencies deployed** — all SAP Commerce extensions declared as `COMMERCE` dependencies must be present in the current deployment.
- **Install configuration provided** — if the extension defines a `configurationSchema`, a valid configuration must be supplied before installation can proceed.

## Installing an Extension from HAC

To install all extensions of a repository at once, see [Actions for All Extensions of a Repository](actions-for-all-extensions-of-a-repository.md).

The management of extension deployments is done from the SAP Commerce Cloud Administration Console (HAC) under **Easy > Extensions**, which lists the extensions of all repositories. To send somebody a link to an extension, open it and copy the address of the page. Before installing an extension you must first update the repository to fetch the latest revision.

The list shows the status of each extension in words, and a button for the next step. Those that need attention are at the top.

<figure markdown="1" style="text-align:center">

![List of the extensions with their status and next step](assets/images/extensions-list.png)

<figcaption><u>Figure 2 — The extensions of the shop with their status and next step.</u></figcaption>
</figure>

| Status | Meaning | Next step |
|---|---|---|
| Last action failed | The last action ended with an error | **See what failed** opens the event log |
| Installing, 45 % | An action is running on a node of the cluster | **Follow** opens the event log |
| Update available | The repository has another content than the installed one | **Upgrade** |
| Installed, with warnings | The last action ended with a warning | **See the warning** opens the page of the extension with the reason |
| No longer in the repository | It is installed, but the repository does not have it any more | |
| Not installed | | **Install**, or **See requirements** if something has to be installed first |
| Up to date | | |

If more than one is true, the first one in the table is shown. A new commit that does not change the extension is not an update.

**Install** and **Upgrade** start at once. With dots, as in **Install…**, a page asks for something first: the settings of the extension, see [Easy Installation Wizard](building-blocks/easy-core/easy-installer/easy-installation-wizard.md#required-and-stored-values), or the release of a system extension.

- **Search** looks in the name, the description, the tags, the authors and the id while you type.
- The buttons **Needs attention**, **Updates**, **Installed** and **Not installed** show only these extensions. A click on a heading of the table sorts by it. The address of the page has all of this, so you can send it to somebody.
- **Check for updates** fetches all repositories one after the other and names the new versions and extensions.

While something runs, the page says above the list what it is, who has started it and how many nodes are done. This is also shown for actions of other users, after 30 seconds at most. Other actions on the same repository wait until it is done.

### Page of an Extension

Click the name of an extension to open its page. The address leads to this page again, so you can send it to somebody.

<figure markdown="1" style="text-align:center">

![Page of an extension](assets/images/extension-details.png)

<figcaption><u>Figure 3 — Page of an extension with its actions, versions, requirements and nodes.</u></figcaption>
</figure>

| Part | What it says |
|---|---|
| Top | The status, and the actions that are possible now. The most useful one comes first |
| **Versions** | The installed version with its date and user, and the version in the repository |
| **Requires** | All that the extension requires: other easy extensions, extensions of SAP Commerce and the version of the framework, each with its state |
| **Required by** | The installed extensions that require this one |
| **Nodes** | What the last action has done on each node. *Not started* means that the action stopped before it came to this node |
| **About** | The repository, the authors, the tags, the link to the documentation and the id |

A link to the documentation is only shown if it begins with `http://` or `https://`.

#### If Something Is Missing

An extension can't be installed while something that it requires is missing. The page says so before you try, and **Install** is off:

1. Under **Requires**, click the button that leads to the missing extension, and install it there.
2. Go back. The page checks the requirements again.
3. Click **Install** when nothing is missing any more.

If a requirement is *Unknown*, no repository of the shop has it. Add its repository first. An extension of SAP Commerce that is missing has to be added to the build of the shop.

#### After a Failure

<figure markdown="1" style="text-align:center">

![Page of an extension after a failed upgrade](assets/images/extension-failed.png)

<figcaption><u>Figure 4 — A failed upgrade with its reason and what you can do.</u></figcaption>
</figure>

The page has the version, the node, the step and the message, what the other nodes did, and what you can do now. **Open the log** has all details.

- If the first node fails, the other nodes don't start, and the version before stays the installed one. What the steps before the failure have changed on the first node stays until the next installation or reload.
- If only another node fails, the new version is installed, and works on the nodes that are *Done*. Reload the extension to load it on all nodes again.
