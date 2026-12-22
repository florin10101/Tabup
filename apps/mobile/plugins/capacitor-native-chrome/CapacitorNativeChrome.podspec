require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))

Pod::Spec.new do |s|
  s.name = 'CapacitorNativeChrome'
  s.version = package['version']
  s.summary = package['description']
  s.license = package['license']
  s.homepage = 'https://tabup.app'
  s.author = 'Tab Up'
  s.source = { :git => 'https://tabup.app/capacitor-native-chrome.git', :tag => s.version.to_s }
  s.source_files = 'ios/Sources/**/*.{swift,h,m,c,cc,mm,cpp}'
  s.ios.deployment_target = '15.0'
  s.dependency 'Capacitor'
  s.swift_version = '5.1'
end
