package com.kaderbot.nova

import android.content.Intent
import android.net.Uri
import androidx.activity.result.ActivityResult
import com.arm.aichat.AiChat
import com.arm.aichat.InferenceEngine
import com.getcapacitor.*
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.toList
import java.io.File

@CapacitorPlugin(name = "XhybrisLocalAI")
class XhybrisLocalAiPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var engine: InferenceEngine? = null
    private var modelFile: File? = null

    @PluginMethod
    fun pickAndImportModel(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "application/octet-stream"
        }
        startActivityForResult(call, intent, "onModelPicked")
    }

    @ActivityCallback
    fun onModelPicked(call: PluginCall, result: ActivityResult) {
        if (result.resultCode != android.app.Activity.RESULT_OK) {
            call.reject("Sélection du modèle annulée")
            return
        }
        val uri: Uri = result.data?.data ?: run {
            call.reject("Fichier GGUF introuvable")
            return
        }
        scope.launch {
            try {
                val modelsDir = File(context.filesDir, "models").apply { mkdirs() }
                val destination = File(modelsDir, "SmolLM2-1.7B-Instruct-Q4_K_M.gguf")
                context.contentResolver.openInputStream(uri).use { input ->
                    requireNotNull(input) { "Impossible de lire le fichier sélectionné" }
                    destination.outputStream().use { output -> input.copyTo(output) }
                }
                require(destination.length() > 100_000_000L) { "Le fichier sélectionné ne ressemble pas à un modèle GGUF complet" }
                modelFile = destination
                call.resolve(JSObject().put("path", destination.absolutePath).put("size", destination.length()))
            } catch (error: Exception) {
                call.reject(error.message ?: "Import du modèle impossible", error)
            }
        }
    }

    @PluginMethod
    fun loadModel(call: PluginCall) {
        val path = call.getString("path") ?: modelFile?.absolutePath
        if (path.isNullOrBlank()) {
            call.reject("Aucun modèle importé")
            return
        }
        scope.launch {
            try {
                val localEngine = engine ?: AiChat.getInferenceEngine(context).also { engine = it }
                localEngine.loadModel(path)
                modelFile = File(path)
                call.resolve(JSObject().put("loaded", true).put("path", path).put("size", modelFile!!.length()))
            } catch (error: Exception) {
                call.reject(error.message ?: "Chargement du modèle impossible", error)
            }
        }
    }

    @PluginMethod
    fun testModel(call: PluginCall) {
        val prompt = call.getString("prompt") ?: "Réponds simplement : modèle local opérationnel."
        val maxTokens = call.getInt("maxTokens", 64) ?: 64
        scope.launch {
            try {
                val localEngine = engine ?: throw IllegalStateException("Le modèle n'est pas chargé")
                val tokens = localEngine.sendUserPrompt(prompt, maxTokens).toList().joinToString("")
                call.resolve(JSObject().put("text", tokens).put("provider", "xhybris-local").put("model", "SmolLM2-1.7B-Instruct-Q4_K_M"))
            } catch (error: Exception) {
                call.reject(error.message ?: "Test du modèle impossible", error)
            }
        }
    }

    @PluginMethod
    fun status(call: PluginCall) {
        val state = engine?.state?.value?.javaClass?.simpleName ?: "Unavailable"
        call.resolve(JSObject().put("state", state).put("modelPath", modelFile?.absolutePath ?: ""))
    }

    override fun handleOnDestroy() {
        engine?.cleanUp()
        engine?.destroy()
        scope.cancel()
        super.handleOnDestroy()
    }
}
