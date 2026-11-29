package com.budgetapp

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import com.budgetapp.backup.BackupPackage
import com.budgetapp.backup.DrivePackage
import com.budgetapp.config.RemoteConfigPackage
import com.budgetapp.crash.CrashReportModule
import com.budgetapp.crash.CrashReportPackage
import com.budgetapp.lock.AppLockPackage
import com.budgetapp.push.NotificationAccessPackage
import com.budgetapp.sms.BankSourcesPackage
import com.budgetapp.sms.SmsInboxPackage
import com.budgetapp.update.AppUpdatePackage
import com.budgetapp.update.ReleasePushService
import com.budgetapp.update.UpdateCheckWorker
import com.budgetapp.update.UpdateNotices

class MainApplication : Application(), ReactApplication {

    // New Architecture: one ReactHost (bridgeless); our modules still register as packages
    override val reactHost: ReactHost by lazy {
        getDefaultReactHost(
            context = applicationContext,
            packageList = PackageList(this).packages + listOf(
                NotificationAccessPackage(), SmsInboxPackage(), AppInfoPackage(), BackupPackage(), AppLockPackage(),
                BankSourcesPackage(), AppUpdatePackage(), CrashReportPackage(), RemoteConfigPackage(), DrivePackage(),
            ),
        )
    }

    override fun onCreate() {
        super.onCreate()
        loadReactNative(this)
        // crash reports: a release build with Firebase only
        CrashReportModule.setUp(this)
        // a newer release with the app closed too: its push (Firebase), and a check once a day if that one is lost
        ReleasePushService.subscribe(this)
        // «Доступна версия» of the version that is installed now: gone
        UpdateNotices.clearStale(this, opened = false)
        UpdateCheckWorker.schedule(this)
    }
}
